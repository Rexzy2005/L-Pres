"""Run on disposable PostgreSQL in GitHub Actions only."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import text

from app.ilms.access import Actor, get_actor
from app.ilms.comms.messaging import grant_conversation, revoke_conversation_member
from app.ilms.comms.notifications import acknowledge_delivery, notify, process_one
from app.ilms.comms.storage import get_storage

API = "/api/v1/ilms"
IMAGE = b"\x89PNG\r\n\x1a\nexample-only"


def person(db, phone):
    user = uuid4()
    db.execute(text("INSERT INTO users(id,full_name,phone,hashed_password,role,status,created_at,updated_at) "
                    "VALUES(:id,'Test User',:phone,'unused','farmer','active',now(),now())"),
               {"id":user,"phone":phone})
    return user


class TestStore:
    __test__ = False

    def __init__(self):
        self.objects={}

    def put(self,key,payload,content_type):
        self.objects[key]=payload

    def get(self,key,expected_size):
        result=self.objects[key]
        assert len(result)==expected_size
        return iter([result])

    def delete(self,key):
        del self.objects[key]


def switch(client, user, role="farmer"):
    client.app.dependency_overrides[get_actor]=lambda: Actor(user_id=user,role=role,district=None)


def test_scoped_conversation_attach_read_and_revoke(client, db_session):
    a,b,outsider=(person(db_session,"0801111100"+str(n)) for n in (1,2,3))
    context=uuid4()
    thread=grant_conversation(db_session,"support_request",context,[a,b],title="Field support")
    assert thread==grant_conversation(db_session,"support_request",context,[b,a],title="Field support")
    db_session.commit()
    store=TestStore()
    client.app.dependency_overrides[get_storage]=lambda:store
    try:
        switch(client,a)
        response=client.post(API+"/conversations",json={"context_type":"support_request","context_id":str(context)})
        assert response.status_code==200
        assert response.json()["id"]==str(thread)
        form={"resource_type":"conversation","resource_id":str(thread)}
        bogus=client.post(API+"/files",data=form,files={"file":("report.png",b"not an image","image/png")})
        assert bogus.status_code==415
        upload=client.post(API+"/files",data=form,files={"file":("report.png",IMAGE,"image/png")})
        assert upload.status_code==201, upload.text
        file=upload.json()["id"]
        assert "object_key" not in upload.json()
        switch(client,b)
        assert client.get(API+"/files/"+file).status_code==404
        switch(client,a)
        request={"body":"Check the attached photo","attachment_ids":[file]}
        sent=client.post(f"{API}/conversations/{thread}/messages",json=request)
        assert sent.status_code==201,sent.text
        assert client.post(f"{API}/conversations/{thread}/messages",json=request).status_code==422
        assert client.delete(API+"/files/"+file).status_code==404
        switch(client,outsider,"admin")
        assert client.get(f"{API}/conversations/{thread}").status_code==404
        assert client.get(API+"/files/"+file+"/download").status_code==404
        switch(client,b)
        listed=client.get(API+"/conversations").json()
        assert listed["items"][0]["unread_count"]==1
        fetched=client.get(API+"/files/"+file+"/download")
        assert fetched.status_code==200 and fetched.content==IMAGE
        assert fetched.headers["cache-control"]=="private, no-store"
        ack=client.post(f"{API}/conversations/{thread}/read")
        assert ack.status_code==204
        assert client.get(API+"/conversations").json()["items"][0]["unread_count"]==0
        revoke_conversation_member(db_session,"support_request",context,b)
        db_session.commit()
        assert client.get(f"{API}/conversations/{thread}").status_code==404
        assert client.get(API+"/files/"+file).status_code==404
    finally:
        client.app.dependency_overrides.pop(get_actor,None)
        client.app.dependency_overrides.pop(get_storage,None)


def test_notifications_audience_read_and_external_evidence(client,db_session):
    a,b=(person(db_session,"0801111100"+str(n)) for n in (4,5))
    db_session.commit()
    switch(client,a)
    try:
        assert client.put(API+"/notifications/preferences",json={"kind":"message","channel":"sms","enabled":True}).status_code==200
        first=notify(db_session,a,"message","New activity","Private content",event_key="stable-key")
        assert first is not None
        assert notify(db_session,a,"message","Duplicate",event_key="stable-key") is None
        notify(db_session,a,"message","Future notice",available_at=datetime.now(timezone.utc)+timedelta(days=1))
        db_session.commit()
        assert client.get(API+"/notifications").json()["unread_count"]==1
        switch(client,b)
        assert client.get(API+"/notifications").json()=={"items":[],"unread_count":0,"next_offset":None}
        assert client.post(f"{API}/notifications/{first}/read").status_code==404
        switch(client,a)
        assert client.post(API+"/notifications/read-all").json()["read_count"]==1
        assert process_one(db_session,{}) is False

        class Gateway:
            def submit(self,recipient,template,*,idempotency_key):
                assert recipient==a and template=="workspace_update" and idempotency_key
                return "provider-confirmation"

        assert process_one(db_session,{"sms":Gateway()}) is True
        assert db_session.execute(text("SELECT status FROM ilms_delivery_outbox WHERE notification_id=:n"),
                                  {"n":first}).scalar_one()=="accepted"
        assert acknowledge_delivery(db_session,"sms","provider-confirmation")
        assert db_session.execute(text("SELECT status FROM ilms_delivery_outbox WHERE notification_id=:n"),
                                  {"n":first}).scalar_one()=="delivered"
        db_session.rollback()
    finally:
        client.app.dependency_overrides.pop(get_actor,None)
