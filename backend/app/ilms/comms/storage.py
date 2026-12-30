"""Central, private object storage; no application data goes to a public URL."""
from collections.abc import Iterator
from functools import lru_cache
import os
from pathlib import PurePath
import re
from typing import Protocol
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import HTTPException, UploadFile
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ilms.access import Actor
from .messaging import get_conversation

MAX_FILE_BYTES = 5 * 1024 * 1024
DOCUMENT_TYPES = ("application/pdf", "image/jpeg", "image/png", "image/webp")
IMAGES = DOCUMENT_TYPES[1:]
CLASSIFICATIONS = {
    "conversation": ("message_attachment",DOCUMENT_TYPES),
    "health_case": ("health_evidence",DOCUMENT_TYPES),
    "support_request": ("farmer_attachment",DOCUMENT_TYPES),
    "tracking_incident": ("security_evidence",DOCUMENT_TYPES),
    "livestock_animal": ("livestock_photo",IMAGES),
    "trade_listing": ("exchange_photo",IMAGES),
    "institution": ("institution_document",DOCUMENT_TYPES),
}


class ObjectStorage(Protocol):
    def put(self, key: str, payload: bytes, content_type: str) -> None: ...
    def get(self, key: str, expected_size: int) -> Iterator[bytes]: ...
    def delete(self, key: str) -> None: ...


class NeonObjectStorage:
    def __init__(self, client, bucket: str):
        self.client, self.bucket = client, bucket

    def put(self, key: str, payload: bytes, content_type: str) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=payload,
                               ContentType=content_type, CacheControl="private, no-store")

    def get(self, key: str, expected_size: int) -> Iterator[bytes]:
        response=self.client.get_object(Bucket=self.bucket,Key=key)
        stream=response["Body"]
        if response.get("ContentLength") != expected_size:
            stream.close()
            raise RuntimeError("Stored object does not match metadata")

        def chunks():
            try:
                yield from stream.iter_chunks(chunk_size=64*1024)
            finally:
                stream.close()
        return chunks()

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket,Key=key)


def storage_configuration() -> dict[str, str]:
    if os.environ.get("ILMS_STORAGE_PROVIDER") != "neon":
        raise HTTPException(503,"Private file storage is not configured")
    names=("ENDPOINT","REGION","BUCKET","ACCESS_KEY_ID","SECRET_ACCESS_KEY")
    values={n:os.environ.get("NEON_STORAGE_"+n,"").strip() for n in names}
    try:
        parsed = urlsplit(values["ENDPOINT"])
        port = parsed.port
    except ValueError:
        raise HTTPException(503,"Private file storage configuration is incomplete") from None
    if (not all(values.values()) or port == 0 or parsed.scheme!="https" or not parsed.hostname
        or not parsed.hostname.endswith(".neon.tech") or parsed.username or parsed.password
        or parsed.query or parsed.fragment or parsed.path not in ("","/")):
        raise HTTPException(503,"Private file storage configuration is incomplete")
    return values


@lru_cache(maxsize=1)
def get_storage() -> ObjectStorage:
    values = storage_configuration()
    from boto3 import client
    from botocore.config import Config
    s3=client("s3", endpoint_url=values["ENDPOINT"], region_name=values["REGION"],
              aws_access_key_id=values["ACCESS_KEY_ID"], aws_secret_access_key=values["SECRET_ACCESS_KEY"],
              aws_session_token=os.environ.get("NEON_STORAGE_SESSION_TOKEN"),
              config=Config(signature_version="s3v4",s3={"addressing_style":"path"},
                            request_checksum_calculation="when_required",
                            response_checksum_validation="when_required",
                            connect_timeout=5,read_timeout=20,retries={"max_attempts":2,"mode":"standard"}))
    return NeonObjectStorage(s3,values["BUCKET"])


def matches_type(payload: bytes, content_type: str) -> bool:
    if content_type=="image/png":
        return payload.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type=="image/jpeg":
        return payload.startswith(b"\xff\xd8\xff")
    if content_type=="image/webp":
        return payload.startswith(b"RIFF") and payload[8:12]==b"WEBP"
    if content_type=="application/pdf":
        return payload.startswith(b"%PDF-")
    return False


def validate_files(db: Session, uploader: UUID, resource_type: str, resource_id: UUID,
                   ids: list[UUID], *, pending_message=False) -> None:
    if not ids:
        return
    rows=db.execute(text("""
        SELECT id,message_id FROM ilms_private_files
        WHERE id=ANY(:ids) AND owner_id=:owner AND resource_type=:type AND resource_id=:resource
            AND deleted_at IS NULL FOR UPDATE
    """), {"ids":ids,"owner":uploader,"type":resource_type,"resource":resource_id}).mappings().all()
    if len(rows)!=len(set(ids)) or (pending_message and any(row["message_id"] for row in rows)):
        raise HTTPException(422,"One or more attachments are not available for this resource")


def ensure_resource_access(db: Session, actor: Actor, resource_type: str, resource_id: UUID, *, write=False) -> None:
    if resource_type == "conversation":
        get_conversation(db,actor.user_id,resource_id)
        return
    if resource_type in {"health_case","support_request"}:
        from app.ilms.health.service import health_case_participants, support_participants
        resolve = health_case_participants if resource_type=="health_case" else support_participants
        if actor.user_id in resolve(db,actor,resource_id):
            return
    if resource_type == "tracking_incident":
        from app.ilms.gps import incident_file_access
        if incident_file_access(db,actor,resource_id,write=write):
            return
    if resource_type == "trade_listing":
        from app.ilms.trade import can_upload_listing_files, can_view_listing_files
        check=can_upload_listing_files if write else can_view_listing_files
        if check(db,actor,resource_id):
            return
    if resource_type == "livestock_animal":
        from app.ilms.records_access import animal_for_actor
        animal_for_actor(db,actor,resource_id,write=write)
        return
    if resource_type == "institution":
        row=db.execute(text("""
            SELECT o.district, o.status,
                EXISTS (SELECT 1 FROM ilms_trade_members m WHERE m.organization_id=o.id
                    AND m.user_id=:actor AND m.active) AS member
            FROM ilms_trade_organizations o WHERE o.id=:id
        """), {"actor":actor.user_id,"id":resource_id}).mappings().one_or_none()
        if row and (actor.can("manage-organizations",row["district"]) or actor.can("manage-accounts",row["district"])
                    or not write and actor.role=="partner" and row["member"] and row["status"]=="approved"):
            return
    raise HTTPException(404,"File resource not found")


def upload_file(db: Session, actor: Actor, resource_type: str, resource_id: UUID, file: UploadFile,
                storage: ObjectStorage) -> dict:
    spec=CLASSIFICATIONS.get(resource_type)
    if spec is None:
        raise HTTPException(422,"Unsupported file resource")
    classification, content_types = spec
    ensure_resource_access(db,actor,resource_type,resource_id,write=True)
    if file.content_type not in content_types:
        raise HTTPException(415,"Choose a supported file type")
    payload=file.file.read(MAX_FILE_BYTES+1)
    if not payload or len(payload)>MAX_FILE_BYTES:
        raise HTTPException(413,"Choose a file up to 5 MB")
    if not matches_type(payload,file.content_type):
        raise HTTPException(415,"File contents do not match the declared type")
    filename=re.sub(r"[^a-zA-Z0-9._ -]","_",PurePath((file.filename or "attachment").replace("\\","/")).name)[:150] or "attachment"
    file_id=uuid4()
    key=f"ilms/{classification}/{file_id.hex}"
    try:
        storage.put(key,payload,file.content_type)
    except Exception:
        raise HTTPException(503,"Private storage is unavailable") from None
    try:
        row=db.execute(text("""
            INSERT INTO ilms_private_files(id,object_key,filename,content_type,size_bytes,classification,owner_id,resource_type,resource_id)
            VALUES(:id,:key,:filename,:type,:size,:class,:owner,:resource_type,:resource_id)
            RETURNING id,filename,content_type,size_bytes,classification,resource_type,resource_id,created_at
        """), {"id":file_id,"key":key,"filename":filename,"type":file.content_type,"size":len(payload),
                "class":classification,"owner":actor.user_id,"resource_type":resource_type,"resource_id":resource_id}).mappings().one()
    except Exception:
        try:
            storage.delete(key)
        except Exception:
            pass
        raise
    return dict(row)


def authorize_file(db: Session, actor: Actor, identifier: UUID, *, pending_owner=False):
    row=db.execute(text("""
        SELECT f.* FROM ilms_private_files f WHERE f.id=:id AND f.deleted_at IS NULL
    """ + (" FOR UPDATE" if pending_owner else "")), {"id":identifier}).mappings().one_or_none()
    if not row:
        raise HTTPException(404,"File not found")
    if row["resource_type"]=="conversation":
        get_conversation(db,actor.user_id,row["resource_id"])
        if row["message_id"] is None and row["owner_id"]==actor.user_id:
            return row
        if row["message_id"] is not None and not pending_owner:
            return row
    elif not pending_owner:
        ensure_resource_access(db,actor,row["resource_type"],row["resource_id"])
        if row["resource_type"]=="trade_listing" and row["owner_id"]!=actor.user_id:
            linked=db.execute(text("SELECT 1 FROM ilms_trade_listings WHERE id=:listing AND photo_id=:file"),
                              {"listing":row["resource_id"],"file":identifier}).scalar()
            if not linked:
                raise HTTPException(404,"File not found")
        return row
    elif row["owner_id"]==actor.user_id and row["resource_type"] in {"trade_listing","livestock_animal"}:
        ensure_resource_access(db,actor,row["resource_type"],row["resource_id"],write=True)
        linked=db.execute(text("SELECT 1 FROM ilms_trade_listings WHERE photo_id=:file"),{"file":identifier}).scalar()
        if not linked:
            return row
    raise HTTPException(404,"File not found")
