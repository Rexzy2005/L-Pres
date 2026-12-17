"""Codec-only fixture cases. No broker, credentials, or network service is required."""
import json
from uuid import uuid4

from jsonschema import Draft202012Validator
import pytest

from app.ilms.hardware_protocol_v1 import CODEC, schema
from app.ilms.hardware_transport import PermanentEventError, TransportConfig, TransportConfigurationError

UID="a1000000-0000-4000-8000-000000000001"
SECOND="a1000000-0000-4000-8000-000000000002"
TOKEN="example_device_credential_not_a_live_secret"
NOW="2026-12-17T05:00:00Z"
TOP=f"ilms/v1/devices/{UID}/"
BASE={"event_id":"synthetic-9","observed_at":NOW}
ENV={"HARDWARE_INTEGRATION_ENABLED":"true","HARDWARE_TRANSPORT":"mqtt","MQTT_HOST":"broker.invalid",
     "MQTT_USERNAME":"synthetic","MQTT_PASSWORD":"not-a-real-secret"}


def packet(body,**values):
    return json.dumps({"version":1,"device_uid":UID,"credential":TOKEN,"body":{**BASE,**body},
                       **values},separators=(",",":")).encode()


def test_schema_and_default_family_mapping_align():
    document=schema()
    Draft202012Validator.check_schema(document)
    config=TransportConfig.from_env(ENV)
    assert config.contract_id=="ilms-v1" and config.codec_module=="app.ilms.hardware_protocol_v1"
    assert config.client_id=="ilms-backend"
    families={topic.split("/+/",1)[1] for topic in (*config.subscriptions,*config.outgoing.values())}
    assert families==set(document["x-ilms-topic-schemas"])
    assert TOP.replace(UID,"+")+"presence" in config.subscriptions
    no_command=TransportConfig.from_env({**ENV,"MQTT_COMMAND_TOPIC":""})
    assert "command" not in no_command.outgoing
    for changes in ({"MQTT_TOPIC_PREFIX":"unreviewed/v99"}, {"MQTT_TELEMETRY_TOPIC":"wrong/+"},
                    {"MQTT_CODEC_MODULE":"app.ilms.hardware_protocol_different"}):
        with pytest.raises(TransportConfigurationError):
            TransportConfig.from_env({**ENV,**changes})


@pytest.mark.parametrize(("suffix","body","expected"),[
    ("telemetry",{"kind":"position","latitude":9.91,"longitude":8.89,
                   "speed_mps":5,"heading_deg":180,"altitude_m":1100,"satellites":4},"telemetry"),
    ("telemetry",{"kind":"battery-low","battery":15},"telemetry"),
    ("heartbeat",{"online":True,"gps_valid":False,"battery_percent":78},"device_status"),
    ("presence",{"online":False},"device_status"),
    ("events",{"kind":"gate-entry"},"telemetry"),
    ("events",{"kind":"local_boundary","fence_id":SECOND,"fence_version":6,"transition":"entry",
                "latitude":9.91,"longitude":8.89},"local_boundary"),
    ("config/ack",{"dispatch_id":SECOND,"version":6,"success":True},"config_ack"),
    ("commands/ack",{"dispatch_id":SECOND,"success":True,"evidence_event_id":"synthetic-fix"},"command_ack"),
    ("sms",{"message_id":"synthetic-sms","event_type":"test","status":"delivered"},"sms_receipt"),
])
def test_inbound_topic_decodes_to_bound_runtime_shape(suffix,body,expected):
    result=CODEC.decode(TOP+suffix,packet(body))
    assert result["device_id"]==UID and result["credential"]==TOKEN and result["type"]==expected
    assert "kind" not in result["body"] if expected=="local_boundary" else result["body"]=={**BASE,**body}


def test_wrong_topic_credential_timestamp_and_multikey_are_rejected_without_leaks():
    good={"kind":"position","latitude":9.91,"longitude":8.89}
    for topic,message in (
        (TOP+"commands",packet(good)), (TOP.replace(UID,SECOND)+"telemetry",packet(good)),
        (TOP+"telemetry",packet(good,credential="bad")), (TOP+"telemetry",packet(good,version=True)),
        (TOP+"telemetry",packet({**good,"heading_deg":360})), (TOP+"telemetry",packet(good).replace(b"9.91",b"1e999")),
        (TOP+"telemetry",packet({**good,"observed_at":1765968818})),
        (TOP+"telemetry",packet(good).replace(b'"observed_at"',b'"event_id":"duplicate","observed_at"')),
        (TOP+"telemetry",b" "*9000),
    ):
        with pytest.raises(PermanentEventError) as err:
            CODEC.decode(topic,message)
        assert TOKEN not in str(err.value)


def test_outbound_expiry_and_body_are_part_of_wire_contract():
    envelope={"device_id":UID,"type":"command","id":str(uuid4()),"expires_at":NOW,
              "body":{"kind":"request_location"}}
    topic,payload=CODEC.encode(envelope)
    assert topic==TOP+"commands"
    assert json.loads(payload)=={"version":1,"device_uid":UID,"dispatch_id":envelope["id"],
                                "expires_at":NOW,"body":{"kind":"request_location"}}
    _,config=CODEC.encode({**envelope,"type":"config","body":{
        "version":2,"settings":{},"notifications":{},"geofence":None}})
    assert json.loads(config)["body"]["settings"]=={}
    with pytest.raises(PermanentEventError):
        CODEC.encode({**envelope,"expires_at":"not-a-time"})
