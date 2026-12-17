"""Native collar API and worker use the isolated Actions PostgreSQL database."""
from datetime import timedelta
from uuid import uuid4

import pytest

from app.ilms.gps import now
from app.ilms.hardware_runtime import ingest, maintenance
from app.ilms.hardware_transport import PermanentEventError
from test_hardware_registry import SETUP, claim_body, registry  # noqa: F401


@pytest.fixture
def collar(client, registry):
    base, actors, farms = registry
    owner, admin, other = (actors[i][1] for i in ("owner", "admin", "other"))
    farm = farms["intended"]
    response = client.post(base + "/devices", headers=admin, json={
        "farm_id": str(farm), "serial": "CI-NATIVE-1", "capabilities": ["coordinates", "battery", "connectivity"],
        "stale_after_seconds": 180,
    })
    assert response.status_code == 201, response.text
    device = response.json()
    route = f"{base}/devices/{device['id']}"
    issued = client.post(route + "/hardware", headers=admin, json=SETUP)
    assert issued.status_code == 201, issued.text
    assert client.post(f"{base}/farms/{farm}/claim", headers=owner, json=claim_body(issued.json())).status_code == 200
    assert client.put(route+"/status", headers=admin, json={"status": "active"}).status_code == 200
    return route, device, owner, other, admin


def event(device, kind, **body):
    body.setdefault("event_id", uuid4().hex)
    body.setdefault("observed_at", now().isoformat())
    return {"device_id": device["id"], "credential": device["ingest_token"], "type": kind, "body": body}


def test_owner_settings_publication_and_application_are_distinct(client, collar):
    route, device, owner, other, _ = collar
    assert client.get(route+"/settings", headers=other).status_code == 404
    assert client.get(route+"/hardware", headers=owner).json()["transport_status"] == "not_configured"
    settings = {"reporting_interval_seconds": 90, "heartbeat_interval_seconds": 60}
    saved = client.put(route+"/settings", headers=owner, json=settings)
    assert saved.status_code == 200, saved.text
    assert saved.json()["status"] == "queued" and saved.json()["applied_version"] == 0
    published = []
    maintenance(lambda envelope: published.append(envelope) is None)
    assert len(published) == 1 and published[0]["body"]["version"] == 1
    assert client.get(route+"/settings", headers=owner).json()["status"] == "published"
    assert client.get(route+"/settings", headers=owner).json()["applied_version"] == 0
    wrong = event(device, "config_ack", dispatch_id=published[0]["id"], version=2, success=True)
    with pytest.raises(PermanentEventError):
        ingest(wrong)
    ack = event(device, "config_ack", dispatch_id=published[0]["id"], version=1, success=True)
    assert ingest(ack)["accepted"]
    assert ingest(ack)["duplicate"]
    synced = client.get(route+"/settings", headers=owner).json()
    assert (synced["version"], synced["published_version"], synced["applied_version"], synced["status"]) == (1, 1, 1, "succeeded")
    assert client.put(route+"/settings", headers=owner, json=settings).json()["version"] == 1


def test_status_command_requires_matching_result_and_blocks_foreign_data(client, collar, monkeypatch):
    route, device, owner, other, admin = collar
    assert client.post(route+"/commands", headers=owner, json={"kind": "request_status"}).status_code == 503
    for key, value in {
        "HARDWARE_INTEGRATION_ENABLED": "true", "HARDWARE_TRANSPORT": "mqtt",
        "MQTT_VERIFIED_CONTRACT_ID": "ci-contract", "MQTT_CODEC_MODULE": "ci-codec",
        "MQTT_COMMAND_TOPIC": "synthetic/ci/command",
    }.items():
        monkeypatch.setenv(key, value)
    command = client.post(route+"/commands", headers=owner, json={"kind": "request_status"})
    assert command.status_code == 202, command.text
    assert command.json()["status"] == "queued"
    assert client.post(route+"/commands", headers=owner, json={"kind": "request_status"}).status_code == 429
    assert client.get(route+"/commands", headers=admin).status_code == 404
    maintenance(lambda _: True)
    assert client.get(route+"/commands", headers=owner).json()["items"][0]["status"] == "published"
    result = event(device, "device_status", gps_valid=False, online=True, battery_percent=74, wifi_rssi_dbm=-84)
    with pytest.raises(PermanentEventError):
        ingest({**result, "credential": "x"*43})
    ingest(result)
    ack = event(device, "command_ack", dispatch_id=command.json()["id"], success=True,
                evidence_event_id=result["body"]["event_id"])
    ingest(ack)
    assert client.get(route+"/commands", headers=owner).json()["items"][0]["status"] == "succeeded"
    state = client.get(route+"/hardware", headers=owner)
    assert "no-store" in state.headers["cache-control"]
    assert state.json()["connection_status"] == "acquiring_gps"
    assert state.json()["battery_percent"] == 74 and state.json()["gps_valid"] is False
    assert client.get(route+"/hardware", headers=other).status_code == 404


def test_collar_sms_delivery_is_not_inferred_from_submission(client, collar, monkeypatch):
    route, device, owner, other, _ = collar
    monkeypatch.setenv("HARDWARE_SMS_ENABLED", "true")
    prefs = client.put(route+"/notification-preferences", headers=owner,
                      json={"sms_enabled": True, "recipient": "+2348012345678"})
    assert prefs.status_code == 200, prefs.text
    receipt = event(device, "sms_receipt", message_id="ci-sms", event_type="low_battery", status="submitted",
                    observed_at=(now()-timedelta(seconds=1)).isoformat(), recipient_last_four="5678")
    ingest(receipt)
    history = client.get(route+"/sms-deliveries", headers=owner).json()["items"]
    assert history[0]["status"] == "submitted"
    ingest(event(device, "sms_receipt", message_id="ci-sms", event_type="low_battery", status="delivered",
                 recipient_last_four="5678"))
    history = client.get(route+"/sms-deliveries", headers=owner)
    assert [row["status"] for row in history.json()["items"]] == ["delivered"]
    assert "+2348012345678" not in history.text
    with pytest.raises(PermanentEventError):
        ingest(event(device, "sms_receipt", message_id="ci-sms", event_type="low_battery",
                     status="submitted", recipient_last_four="5678"))
    assert client.get(route+"/sms-deliveries", headers=other).status_code == 404


def test_postgis_distance_when_installed(db_session):
    from sqlalchemy import text
    from app.ilms.hardware_spatial import geography_distance

    installed = db_session.execute(text("SELECT 1 FROM pg_extension WHERE extname='postgis'")).scalar()
    distance = geography_distance(db_session, 9.8, 8.9, 9.8, 8.901)
    if installed:
        assert 105 < distance < 115
    else:
        assert distance is None
