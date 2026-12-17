"""Persists contextual conversations. Only a domain service may grant a relationship."""
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from .notifications import notify

# Re-evaluate organizational access on every read; stale conversation grants
# must not bypass suspension, departure or credential revocation.
CONVERSATION_SCOPE = """
    NOT EXISTS (
        SELECT 1 FROM ilms_trade_engagements e
        WHERE c.context_type='trade_engagement' AND e.id=c.context_id
          AND e.requester_id=:user AND e.organization_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM ilms_trade_members tm
              JOIN ilms_trade_organizations org ON org.id=tm.organization_id
              WHERE tm.organization_id=e.organization_id AND tm.user_id=:user
                AND tm.active AND org.status='approved'
          )
    )
"""


def grant_conversation(db: Session, context_type: str, context_id: UUID,
                       participants: list[UUID] | tuple[UUID, ...], *, title: str | None = None) -> UUID:
    members = sorted({UUID(str(member)) for member in participants})
    if not 2 <= len(members) <= 5 or not context_type or len(context_type)>32:
        raise ValueError("Expected a supported conversation context and 2 to 5 participants")
    if db.execute(text("SELECT count(*) FROM users WHERE id=ANY(:ids) AND status='active'"),{"ids":members}).scalar()!=len(members):
        raise ValueError("All conversation participants must have active user records")
    key = ":".join(str(member) for member in members)
    identifier = db.execute(text("""
        INSERT INTO ilms_conversations(id,context_type,context_id,participant_key,title)
        VALUES(:id,:type,:context,:key,:title)
        ON CONFLICT(context_type,context_id,participant_key) DO UPDATE SET title=EXCLUDED.title
        RETURNING id
    """), {"id":uuid4(),"type":context_type,"context":context_id,"key":key,"title":(title or context_type.replace("_"," ").title())[:160]}).scalar_one()
    for member in members:
        db.execute(text("""
            INSERT INTO ilms_conversation_members(conversation_id,user_id)
            VALUES(:thread,:member) ON CONFLICT(conversation_id,user_id) DO NOTHING
        """), {"thread":identifier,"member":member})
    return identifier


def revoke_conversation_member(db: Session, context_type: str, context_id: UUID, user_id: UUID) -> None:
    db.execute(text("""
        DELETE FROM ilms_conversation_members m USING ilms_conversations c
        WHERE c.id=m.conversation_id AND c.context_type=:type AND c.context_id=:context AND m.user_id=:user
    """), {"type":context_type,"context":context_id,"user":user_id})


def get_conversation(db: Session, user: UUID, thread: UUID, *, lock: bool = False):
    query = """
        SELECT c.id,c.context_type,c.context_id,c.title,c.created_at,c.updated_at,m.read_at
        FROM ilms_conversations c JOIN ilms_conversation_members m ON m.conversation_id=c.id
        JOIN users u ON u.id=m.user_id AND u.status='active'
        WHERE c.id=:thread AND m.user_id=:user AND
    """+CONVERSATION_SCOPE
    row = db.execute(text(query + (" FOR UPDATE OF c,m" if lock else "")), {"user":user,"thread":thread}).mappings().one_or_none()
    if not row:
        raise HTTPException(404, "Conversation not found")
    return row


def send_message(db: Session, user: UUID, thread: UUID, body: str, file_ids: list[UUID]):
    from .storage import validate_files
    conversation=get_conversation(db,user,thread,lock=True)
    if conversation["context_type"]=="trade_engagement":
        allowed=db.execute(text("""
            SELECT 1 WHERE NOT EXISTS (
                SELECT 1 FROM ilms_trade_engagements e
                WHERE e.id=:context AND e.organization_id IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM ilms_trade_members tm
                    JOIN ilms_trade_organizations org ON org.id=tm.organization_id
                    WHERE tm.organization_id=e.organization_id AND tm.user_id=e.requester_id
                        AND tm.active AND org.status='approved'
                )
            )
        """),{"context":conversation["context_id"]}).scalar()
        if not allowed:
            raise HTTPException(409,"The organization cannot receive new messages")
    if not body.strip() and not file_ids:
        raise HTTPException(422,"Write a message or add an attachment")
    if len(set(file_ids)) != len(file_ids):
        raise HTTPException(422,"Duplicate attachments")
    validate_files(db,user,"conversation",thread,file_ids, pending_message=True)
    identifier = uuid4()
    row = db.execute(text("""
        INSERT INTO ilms_messages(id,conversation_id,sender_id,body) VALUES(:id,:thread,:sender,:body)
        RETURNING id,conversation_id,sender_id,body,created_at
    """), {"id":identifier,"thread":thread,"sender":user,"body":body.strip()}).mappings().one()
    if file_ids:
        db.execute(text("UPDATE ilms_private_files SET message_id=:message WHERE id=ANY(:files)"),
                   {"message":identifier,"files":file_ids})
    db.execute(text("UPDATE ilms_conversations SET updated_at=:at WHERE id=:thread"),{"thread":thread,"at":row["created_at"]})
    recipient_ids = db.execute(text("""
        SELECT user_id FROM ilms_conversation_members WHERE conversation_id=:thread AND user_id<>:sender
    """), {"thread":thread,"sender":user}).scalars().all()
    for recipient in recipient_ids:
        notify(db,recipient,"message","New message","Open the conversation to read it.",
               resource_type="conversation",resource_id=thread,event_key=f"message:{identifier}")
    return {**row, "attachment_ids":file_ids}
