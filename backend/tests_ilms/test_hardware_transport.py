"""Synthetic fixture only; never connects to a broker."""
from dataclasses import replace
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.ilms.hardware_transport import Frame, MqttTransport, PermanentEventError, TransportConfig, TransportConfigurationError
from app.ilms.hardware_worker import handle_frame


ENV = {
    "HARDWARE_INTEGRATION_ENABLED":"true",
    "HARDWARE_TRANSPORT":"mqtt",
    "MQTT_HOST":"broker.invalid",
    "MQTT_USERNAME":"fixture-user",
    "MQTT_PASSWORD":"not-a-real-secret",
    "MQTT_CLIENT_ID":"fixture-worker",
    "MQTT_VERIFIED_CONTRACT_ID":"synthetic-v1",
    "MQTT_CODEC_MODULE":"app.ilms.hardware_protocol_synthetic",
    "MQTT_TELEMETRY_TOPIC":"isolated-fixture/positions/+",
    "MQTT_COMMAND_TOPIC":"isolated-fixture/commands/+",
}


def test_config_fails_closed_and_tls_verifies():
    for change in (
        {"HARDWARE_INTEGRATION_ENABLED":"false"},{"MQTT_TLS_ENABLED":"false"},
        {"MQTT_HOST":"https://broker.invalid"},{"MQTT_VERIFIED_CONTRACT_ID":""},
        {"MQTT_TELEMETRY_TOPIC":"#"},{"MQTT_COMMAND_TOPIC":ENV["MQTT_TELEMETRY_TOPIC"]},
    ):
        with pytest.raises(TransportConfigurationError):
            TransportConfig.from_env({**ENV,**change})
    config=TransportConfig.from_env(ENV)
    assert config.tls_context().check_hostname
    assert config.tls_context().verify_mode==2
    assert "not-a-real-secret" not in repr(config)


class Codec:
    contract_id="synthetic-v1"
    def decode(self, topic, payload):
        if payload==b"rejected":
            raise PermanentEventError("Do not log contents")
        return {"device_id":str(uuid4()),"credential":"fixture-device-token",
                "type":"telemetry","body":{"example":"fixture"}}
    def encode(self,envelope):
        return "isolated-fixture/commands/one",b"fixture-command"


class FakeClient:
    def __init__(self):
        self.acks=[]
        self.publications=[]
        self.processed=[]
        self.connected=True
        self.reason=0

    def username_pw_set(self,*_args): pass
    def tls_set_context(self,*_args): pass
    def reconnect_delay_set(self,**_kwargs): pass
    def max_inflight_messages_set(self,*_args): pass
    def max_queued_messages_set(self,*_args): pass
    def is_connected(self): return self.connected
    def subscribe(self, topics): return 0,18

    def ack(self, packet_id,qos):
        self.acks.append((packet_id,qos))
        return 0

    def publish(self,topic,payload,*,qos,retain):
        self.publications.append((topic,payload,qos,retain))
        self.on_publish(self,None,1,SimpleNamespace(is_failure=self.reason>=128,value=self.reason),None)
        return SimpleNamespace(rc=0,mid=1,wait_for_publish=lambda timeout:None,is_published=lambda:True)


def connect(transport,fake):
    fake.on_connect(fake,None,None,SimpleNamespace(is_failure=False),None)
    assert not transport.ready
    fake.on_subscribe(fake,None,18,[SimpleNamespace(is_failure=False,value=1)],None)
    assert transport.ready


def test_ack_is_after_persistence_and_not_after_unexpected_failure():
    fake=FakeClient()
    transport=MqttTransport(TransportConfig.from_env(ENV),Codec(),client=fake)
    connect(transport,fake)
    def submit(frame):
        fake.on_message(fake,None,SimpleNamespace(qos=1,retain=False,mid=4,
            topic="isolated-fixture/positions/one",payload=frame))
        return transport.read(timeout=0)
    item=submit(b"ok")
    def persist(normalized):
        assert not fake.acks
        fake.processed.append(normalized["type"])
    handle_frame(transport,item,persist)
    assert fake.processed==["telemetry"] and fake.acks==[(4,1)]
    with pytest.raises(RuntimeError):
        handle_frame(transport,submit(b"ok"),lambda _: (_ for _ in ()).throw(RuntimeError()))
    assert fake.acks==[(4,1)]
    handle_frame(transport,submit(b"rejected"),lambda _: pytest.fail("rejection was ingested"))
    assert fake.acks==[(4,1),(4,1)]
    old=submit(b"ok")
    fake.on_disconnect(fake,None,None,None,None)
    connect(transport,fake)
    assert old.epoch != transport._epoch
    transport.acknowledge(old)
    assert len(fake.acks)==2


def test_publication_waits_for_grant_and_explicit_v5_ack():
    fake=FakeClient()
    transport=MqttTransport(TransportConfig.from_env(ENV),Codec(),client=fake)
    assert not transport.publish({"type":"command"})
    connect(transport,fake)
    assert not transport.publish({"type":"config"})
    fake.reason=135
    assert not transport.publish({"type":"command"})
    fake.reason=0
    assert transport.publish({"type":"command"})
    assert len(fake.publications)==2 and fake.publications[-1][2:]==(1,False)
