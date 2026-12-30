"""Authenticated, participant-scoped communications APIs mounted under /ilms."""
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import Actor, get_actor
from .delivery import available_channels
from .messaging import CONVERSATION_SCOPE, get_conversation, send_message
from .notifications import CHANNELS, CURRENT_RESOURCE, category_allowed_sql
from .storage import ObjectStorage, authorize_file, ensure_resource_access, get_storage, upload_file

router = APIRouter(tags=["ILMS communications"])
Db = Annotated[Session, Depends(get_db)]
User = Annotated[Actor, Depends(get_actor)]
Storage = Annotated[ObjectStorage, Depends(get_storage)]
Limit = Annotated[int, Query(ge=1,le=100)]
Offset = Annotated[int, Query(ge=0,le=10000)]


class ContextRequest(BaseModel):
    context_type: str = Field(pattern=r"^[a-z_]{2,32}$")
    context_id: UUID


class MessageRequest(BaseModel):
    body: str = Field(default="",max_length=4000)
    attachment_ids: list[UUID] = Field(default_factory=list,max_length=5)


class PreferenceRequest(BaseModel):
    kind: str = Field(pattern=r"^(\*|[a-z][a-z0-9_.-]{0,47})$")
    channel: Literal["in_app","sms","email","push"]
    enabled: bool


@router.get("/conversations")
def conversations(actor: User, db: Db, limit: Limit = 25, offset: Offset = 0):
    rows=db.execute(text("""
        SELECT c.id,c.context_type,c.context_id,c.title,c.created_at,c.updated_at,m.read_at,
            (SELECT count(*) FROM ilms_messages msg WHERE msg.conversation_id=c.id
                AND msg.sender_id<>:user AND (m.read_at IS NULL OR msg.created_at>m.read_at)) AS unread_count
        FROM ilms_conversation_members m JOIN ilms_conversations c ON c.id=m.conversation_id
        WHERE m.user_id=:user AND """+CONVERSATION_SCOPE+
        " ORDER BY c.updated_at DESC,c.id DESC LIMIT :limit OFFSET :offset"), {"user":actor.user_id,"limit":limit+1,"offset":offset}).mappings().all()
    return {"items":[dict(row) for row in rows[:limit]],"next_offset":offset+limit if len(rows)>limit else None}


@router.post("/conversations")
def open_conversation(request: ContextRequest, actor: User, db: Db):
    # Conversation grants are made transactionally by the owning domain, not by arbitrary client IDs.
    row=db.execute(text("""
        SELECT c.id FROM ilms_conversation_members m JOIN ilms_conversations c ON c.id=m.conversation_id
        WHERE m.user_id=:user AND c.context_type=:type AND c.context_id=:resource AND """+CONVERSATION_SCOPE+
        " ORDER BY c.updated_at DESC,c.id DESC LIMIT 1"), {"user":actor.user_id,"type":request.context_type,"resource":request.context_id}).scalar()
    if row is None:
        raise HTTPException(404,"Conversation not available for this relationship")
    return dict(get_conversation(db,actor.user_id,row))


@router.get("/conversations/{thread}")
def conversation(thread: UUID, actor: User, db: Db):
    result=dict(get_conversation(db,actor.user_id,thread))
    result["participant_ids"]=db.execute(text("""
        SELECT m.user_id FROM ilms_conversation_members m JOIN users u ON u.id=m.user_id AND u.status='active'
        WHERE m.conversation_id=:thread ORDER BY m.user_id
    """), {"thread":thread}).scalars().all()
    return result


@router.get("/conversations/{thread}/messages")
def history(thread: UUID, actor: User, db: Db, limit: Limit = 50, offset: Offset = 0,
            updated_after: datetime | None = None):
    get_conversation(db,actor.user_id,thread)
    if updated_after is not None and updated_after.utcoffset() is None:
        raise HTTPException(422,"Use an ISO timestamp with timezone")
    query="""
        SELECT m.id,m.conversation_id,m.sender_id,m.body,m.created_at,
            ARRAY(SELECT f.id FROM ilms_private_files f WHERE f.message_id=m.id AND f.deleted_at IS NULL ORDER BY f.created_at,f.id) attachment_ids
        FROM ilms_messages m WHERE m.conversation_id=:thread
    """
    query += (" AND m.created_at>:after ORDER BY m.created_at,m.id" if updated_after is not None
              else " ORDER BY m.created_at DESC,m.id DESC")
    rows=db.execute(text(query+" LIMIT :limit OFFSET :offset"),
                    {"thread":thread,"after":updated_after,"limit":limit+1,"offset":offset}).mappings().all()
    return {"items":[dict(row) for row in rows[:limit]],"next_offset":offset+limit if len(rows)>limit else None}


@router.post("/conversations/{thread}/messages",status_code=201)
def create_message(thread: UUID, request: MessageRequest, actor: User, db: Db):
    result=send_message(db,actor.user_id,thread,request.body,request.attachment_ids)
    db.commit()
    return result


@router.post("/conversations/{thread}/read",status_code=204,response_class=Response)
def acknowledge(thread: UUID, actor: User, db: Db):
    get_conversation(db,actor.user_id,thread,lock=True)
    db.execute(text("""
        UPDATE ilms_conversation_members SET read_at=(
            SELECT GREATEST(clock_timestamp(),MAX(created_at)) FROM ilms_messages WHERE conversation_id=:thread)
        WHERE conversation_id=:thread AND user_id=:user
    """), {"thread":thread,"user":actor.user_id})
    db.commit()
    return Response(status_code=204)


VISIBLE = """n.recipient_id=:user AND n.available_at<=now() AND COALESCE(
    (SELECT p.enabled FROM ilms_notification_preferences p WHERE p.user_id=:user AND p.channel='in_app'
       AND p.kind IN (n.kind,'*') ORDER BY (p.kind=n.kind) DESC LIMIT 1),true) AND """ + CURRENT_RESOURCE + " AND " + category_allowed_sql("n.kind", "n.recipient_id")


@router.get("/notifications")
def notifications(actor: User, db: Db, limit: Limit = 25, offset: Offset = 0, unread_only: bool = False):
    params={"user":actor.user_id,"limit":limit+1,"offset":offset}
    unread=db.execute(text("SELECT count(*) FROM ilms_notifications n WHERE "+VISIBLE+" AND n.read_at IS NULL"),params).scalar_one()
    rows=db.execute(text("""
        SELECT n.id,n.kind,n.title,n.body,n.resource_type,n.resource_id,n.available_at,n.created_at,n.read_at
        FROM ilms_notifications n WHERE """+VISIBLE+(" AND n.read_at IS NULL" if unread_only else "")+
        " ORDER BY n.available_at DESC,n.id DESC LIMIT :limit OFFSET :offset"),params).mappings().all()
    return {"items":[dict(row) for row in rows[:limit]],"unread_count":unread,
            "next_offset":offset+limit if len(rows)>limit else None}


@router.get("/notifications/preferences")
def preferences(actor: User, db: Db):
    rows=db.execute(text("""
        SELECT kind,channel,enabled FROM ilms_notification_preferences
        WHERE user_id=:user ORDER BY kind,channel
    """), {"user":actor.user_id}).mappings().all()
    return {"items":[dict(row) for row in rows],"defaults":{channel:channel=="in_app" for channel in CHANNELS},
            "available":available_channels(db, actor.user_id)}


@router.put("/notifications/preferences")
def set_preference(request: PreferenceRequest, actor: User, db: Db):
    db.execute(text("""
        INSERT INTO ilms_notification_preferences(user_id,kind,channel,enabled)
        VALUES(:user,:kind,:channel,:enabled)
        ON CONFLICT(user_id,kind,channel) DO UPDATE SET enabled=EXCLUDED.enabled
    """), {"user":actor.user_id,**request.model_dump()})
    db.commit()
    return request


@router.post("/notifications/read-all")
def acknowledge_all(actor: User, db: Db):
    result=db.execute(text("UPDATE ilms_notifications n SET read_at=now() WHERE "+VISIBLE+" AND n.read_at IS NULL"),
                      {"user":actor.user_id})
    db.commit()
    return {"read_count":result.rowcount}


@router.post("/notifications/{identifier}/read",status_code=204,response_class=Response)
def acknowledge_notification(identifier: UUID, actor: User, db: Db):
    row=db.execute(text("UPDATE ilms_notifications n SET read_at=COALESCE(read_at,now()) WHERE "+VISIBLE+
                        " AND n.id=:id RETURNING n.id"), {"id":identifier,"user":actor.user_id}).scalar()
    if row is None:
        raise HTTPException(404,"Notification not found")
    db.commit()
    return Response(status_code=204)


@router.get("/files")
def list_files(resource_type: str, resource_id: UUID, actor: User, db: Db,
               limit: Limit = 25, offset: Offset = 0):
    ensure_resource_access(db,actor,resource_type,resource_id)
    rows=db.execute(text("""
        SELECT f.id,f.filename,f.content_type,f.size_bytes,f.classification,f.resource_type,f.resource_id,f.created_at
        FROM ilms_private_files f WHERE f.resource_type=:type AND f.resource_id=:id AND f.deleted_at IS NULL
            AND (f.resource_type<>'conversation' OR f.message_id IS NOT NULL OR f.owner_id=:owner)
            AND (f.resource_type<>'trade_listing' OR f.owner_id=:owner OR EXISTS(
                SELECT 1 FROM ilms_trade_listings l WHERE l.id=f.resource_id AND l.photo_id=f.id))
        ORDER BY f.created_at DESC,f.id DESC LIMIT :limit OFFSET :offset
    """), {"type":resource_type,"id":resource_id,"owner":actor.user_id,"limit":limit+1,"offset":offset}).mappings().all()
    return {"items":[dict(row) for row in rows[:limit]],"next_offset":offset+limit if len(rows)>limit else None}


@router.post("/files",status_code=201)
def put_file(actor: User, db: Db, storage: Storage, resource_type: Annotated[str,Form(max_length=32)],
             resource_id: Annotated[UUID,Form()], file: Annotated[UploadFile,File()]):
    metadata=upload_file(db,actor,resource_type,resource_id,file,storage)
    db.commit()
    return metadata


@router.get("/files/{identifier}")
def file_metadata(identifier: UUID, actor: User, db: Db):
    row=authorize_file(db,actor,identifier)
    return {name:row[name] for name in ("id","filename","content_type","size_bytes","classification","resource_type","resource_id","created_at")}


@router.get("/files/{identifier}/download")
def download(identifier: UUID, actor: User, db: Db, storage: Storage):
    row=authorize_file(db,actor,identifier)
    try:
        payload=storage.get(row["object_key"],row["size_bytes"])
    except Exception:
        raise HTTPException(503,"Private storage is unavailable") from None
    return StreamingResponse(payload,media_type=row["content_type"],headers={
        "Content-Disposition":"attachment; filename*=UTF-8''"+quote(row["filename"],safe=""),
        "Content-Length":str(row["size_bytes"]),"Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff",
    })


@router.delete("/files/{identifier}",status_code=204,response_class=Response)
def discard(identifier: UUID, actor: User, db: Db, storage: Storage):
    row=authorize_file(db,actor,identifier,pending_owner=True)
    try:
        storage.delete(row["object_key"])
    except Exception:
        raise HTTPException(503,"Private storage is unavailable") from None
    db.execute(text("UPDATE ilms_private_files SET deleted_at=now() WHERE id=:id"), {"id":identifier})
    db.commit()
    return Response(status_code=204)
