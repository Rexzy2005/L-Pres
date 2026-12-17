"""Institutional counts must not widen workspace authorization."""

from uuid import uuid4

from app.ilms.access import Actor, get_actor
from app.main import app


def test_metric_scope_does_not_follow_client_district(client):
    supervisor = Actor(user_id=uuid4(), role="supervisor", district="Jos South")
    endpoint = "/api/v1/ilms/institutional/metrics"
    assert client.get(endpoint, params={"area": "registry", "district": "Jos South"}).status_code == 401
    app.dependency_overrides[get_actor] = lambda: supervisor
    try:
        assert client.get(endpoint, params={"area": "registry", "district": "Bassa"}).status_code == 403
        assert client.get(endpoint, params={"area": "security", "district": "Jos South"}).status_code == 403
        valid = client.get(endpoint, params={"area": "registry", "district": "Jos South"})
        assert valid.status_code == 200, valid.text
        assert valid.json()["totals"] == {"registeredFarms": 0, "registeredLivestockEntries": 0}
        assert client.get(endpoint, params={"area": "registry", "district": "Jos South",
                          "from_date": "2026-12-17", "through_date": "2026-12-16"}).status_code == 422
    finally:
        app.dependency_overrides.pop(get_actor, None)
