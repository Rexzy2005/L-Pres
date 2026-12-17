"""End-to-end firmware contract test against CI's real TLS MQTT and PostgreSQL services."""
from datetime import timedelta
import json
import os
from queue import Queue
from secrets import token_urlsafe
from threading import Event, Thread
from time import monotonic, sleep
from uuid import UUID, uuid4

from paho.mqtt import client as mqtt
import pytest

from app.ilms.gps import digest, now
from app.ilms.gps_models import TrackerDevice
from app.ilms.hardware_registry_models import HardwareRegistry
from app.ilms.hardware_runtime import ingest, maintenance
from app.ilms.hardware_transport import MqttTransport, TransportConfig, load_codec
from app.ilms.hardware_worker import run
from app.ilms.records_models import IlmsAnimal, IlmsAnimalIdentifier, IlmsSpecies
from test_hardware_registry import registry  # noqa: F401

pytestmark = pytest.mark.skipif(os.getenv("ILMS_CI_MQTT") != "1", reason="Dedicated isolated CI broker is not running")
DEVICE = UUID("8d501270-410a-455f-9d10-0ca130b9d758")
TOPIC = f"ilms/v1/devices/{DEVICE}"


def until(condition):
    limit = monotonic() + 15
    while monotonic() < limit:
        v = condition()
        if v:
            return v
        sleep(.12)
    raise AssertionError("Timed out waiting for the MQTT pipeline")


def test_tls_worker_ingests_and_round_trips_commands(client, db_session, registry):
    base, actors, farms = registry
    admin_id = actors["admin"][0]
    owner_id, owner = actors["owner"]
    farm_id = farms["intended"]
    token = token_urlsafe(32)
    t = now()
    if not db_session.get(IlmsSpecies, "cattle"):
        db_session.add(IlmsSpecies(code="cattle", label="Cattle"))
        db_session.flush()
    animal = IlmsAnimal(farm_id=farm_id, species="cattle", name="CI contract cow", kind="individual")
    d = TrackerDevice(id=DEVICE, farm_id=farm_id, serial="CI-VIRTUAL", status="active",
        capabilities=["coordinates", "battery", "connectivity", "boundary"], stale_after_seconds=180,
        credential_digest=digest(token), credential_epoch=t, created_at=t)
    db_session.add_all([d, animal])
    db_session.flush()
    db_session.add(HardwareRegistry(device_id=DEVICE, intended_owner_id=owner_id, provisioned_by=admin_id,
        hardware_uid="CI-FIXED-HARDWARE", display_name="CI virtual collar", mqtt_identity="ci-collar",
        provisioned_at=t, updated_at=t, claim_issued_at=t, claim_expires_at=t + timedelta(days=1),
        claimed_by=owner_id, claimed_at=t))
    db_session.add(IlmsAnimalIdentifier(animal_id=animal.id, issuer="tag", value="CI-COW-1",
                      issuer_normalized="tag", value_normalized="ci-cow-1"))
    db_session.commit()
    route = f"{base}/devices/{DEVICE}"
    paired = client.put(route+"/association", headers=owner, json={"animal_id": str(animal.id)})
    assert paired.status_code == 200, paired.text

    config = TransportConfig.from_env()
    transport = MqttTransport(config, load_codec(config))
    stop = Event()
    errors = Queue()
    def background():
        try:
            run(transport, stop, ingest, maintenance)
        except Exception as exc:
            errors.put(type(exc).__name__)
    worker = Thread(target=background, daemon=True)
    worker.start()

    connected, subscribed = Event(), Event()
    outgoing = Queue()
    virtual = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="ilms-ci-collar", protocol=mqtt.MQTTv5)
    virtual.username_pw_set("ci-collar", "isolated-collar-fixture")
    virtual.tls_set(ca_certs=os.environ["MQTT_TLS_CA_PATH"])
    def on_connect(c, _u, _flags, reason, _props):
        if not reason.is_failure:
            connected.set()
            c.subscribe([(TOPIC+"/config", 1), (TOPIC+"/commands", 1)])
    virtual.on_connect = on_connect
    virtual.on_subscribe = lambda _c, _u, _mid, codes, _p: subscribed.set() if all(not r.is_failure for r in codes) else None
    virtual.on_message = lambda _c, _u, msg: outgoing.put((msg.topic, json.loads(msg.payload), msg.retain))

    def report(suffix, *, retain=False, **body):
        body.setdefault("observed_at", now().isoformat())
        body.setdefault("event_id", uuid4().hex)
        payload = {"version": 1, "device_uid": str(DEVICE), "credential": token, "body": body}
        info = virtual.publish(TOPIC+"/"+suffix, json.dumps(payload), qos=1, retain=retain)
        info.wait_for_publish(5)
        assert info.is_published()
        return body["event_id"]

    try:
        until(lambda: transport.ready)
        virtual.connect(os.environ["MQTT_HOST"], int(os.environ["MQTT_PORT"]), keepalive=30)
        virtual.loop_start()
        assert connected.wait(5) and subscribed.wait(5)
        report("heartbeat", retain=True, online=True, battery_percent=5)
        fix = report("telemetry", kind="position", latitude=9.85, longitude=8.87, accuracy_m=12, battery=65)
        pos = until(lambda: client.get(route+"/latest", headers=owner).json().get("position"))
        assert pos["id"] == fix and pos["latitude"] == 9.85
        assert client.get(route+"/hardware", headers=owner).json()["battery_percent"] == 65
        settings = client.put(route+"/settings", headers=owner,
                              json={"heartbeat_interval_seconds": 60, "reporting_interval_seconds": 90})
        assert settings.status_code == 200 and settings.json()["applied_version"] == 0
        topic, packet, retained = outgoing.get(timeout=15)
        assert topic == TOPIC+"/config" and not retained
        assert packet["version"] == 1 and packet["device_uid"] == str(DEVICE) and "credential" not in packet
        assert packet["body"]["settings"]["heartbeat_interval_seconds"] == 60
        report("config/ack", dispatch_id=packet["dispatch_id"], version=packet["body"]["version"], success=True)
        assert until(lambda: client.get(route+"/settings", headers=owner).json()["applied_version"]) == 1
        queued = client.post(route+"/commands", headers=owner, json={"kind": "request_status"})
        assert queued.status_code == 202, queued.text
        topic, packet, retained = outgoing.get(timeout=15)
        assert topic == TOPIC+"/commands" and not retained
        assert packet["dispatch_id"] == queued.json()["id"] and packet["body"]["kind"] == "request_status"
        status = report("heartbeat", online=True, gps_valid=True, battery_percent=64)
        report("commands/ack", dispatch_id=packet["dispatch_id"], success=True, evidence_event_id=status)
        until(lambda: client.get(route+"/commands", headers=owner).json()["items"][0]["status"] == "succeeded")
        assert client.get(route+"/hardware", headers=owner).json()["battery_percent"] == 64
    finally:
        virtual.disconnect()
        virtual.loop_stop()
        stop.set()
        worker.join(timeout=10)
    assert not worker.is_alive() and errors.empty()
