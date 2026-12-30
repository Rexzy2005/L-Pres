"""Workspace summaries compared with independent SQL on the CI database."""

from tests_ilms.dashboard_fixture import PASSWORD, animal, assert_summary, farm, illness, seed


def test_workspace_summary_matches_postgres_for_every_role(client, db_session):
    seeded = seed(db_session)
    db_session.commit()
    for role, phone in seeded["phones"].items():
        signed = client.post("/api/v1/ilms/auth/login", json={"phone": phone, "password": PASSWORD})
        assert signed.status_code == 200, signed.text
        response = client.get(
            "/api/v1/ilms/workspace/summary",
            headers={"Authorization": "Bearer " + signed.json()["accessToken"]},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert_summary(db_session, role, seeded, body)
        if role in {"extension", "coordinator"}:
            queued = client.get("/api/v1/ilms/extension/requests",
                                headers={"Authorization": "Bearer " + signed.json()["accessToken"]})
            assert queued.status_code == 200
            expected = {item["id"] for item in queued.json()["items"] if item["status"] not in {"resolved", "closed"}}
            assert {alert["id"] for alert in body["attention"]} == expected

    # A short preview must not truncate the totals or hide high-priority cases.
    owner = seeded["ids"]["farmer"]
    holding = farm(db_session, owner, "Queue holding", "Jos East")
    for index in range(7):
        subject = animal(db_session, holding.id, f"Queue cow {index}")
        report = illness(db_session, owner, holding, subject, "Jos East", "submitted")
        if index == 0:
            report.urgency = "critical"
    db_session.commit()
    signed = client.post("/api/v1/ilms/auth/login", json={"phone": seeded["phones"]["farmer"], "password": PASSWORD})
    response = client.get(
        "/api/v1/ilms/workspace/summary",
        headers={"Authorization": "Bearer " + signed.json()["accessToken"]},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert next(item["value"] for item in body["metrics"] if item["key"] == "illness") == "8"
    assert len([item for item in body["attention"] if "#case-" in item["href"]]) == 4
    assert body["attention"][0]["priority"]
    assert "Reported as critical" in body["attention"][0]["detail"]


def test_record_timeline_is_bounded_and_scoped_to_active_owned_farms(db_session):
    from datetime import timedelta

    from app.ilms.access import Actor
    from app.ilms.records_models import IlmsFarmRecord
    from app.ilms.records_service import when
    from app.ilms.workspace_summary import farmer_summary
    from tests_ilms.dashboard_fixture import person

    owner = person(db_session, "08099186011", "farmer", "Pankshin", "CI timeline")
    other = person(db_session, "08099186012", "farmer", "Pankshin", "CI unrelated")
    primary = farm(db_session, owner.id, "Primary", "Pankshin")
    elsewhere = farm(db_session, other.id, "Private", "Pankshin")
    closed = farm(db_session, owner.id, "Closed", "Pankshin", active=False)
    expected = []
    today = when()
    for i, place in enumerate([primary] * 6 + [elsewhere, closed]):
        subject = animal(db_session, place.id, f"Cow {i}", status="sold" if i == 0 else "active")
        row = IlmsFarmRecord(farm_id=place.id, animal_id=subject.id, actor_id=place.owner_id,
                             activity="vaccination", note="Private note", effective_on=today - timedelta(days=2),
                             follow_up_on=today + timedelta(days=i - 2 if 0 < i < 6 else 0))
        db_session.add(row)
        db_session.flush()
        if 2 <= i <= 4:
            expected.append(str(row.id))
    actor = Actor(owner.id, "farmer", "Pankshin")
    data = farmer_summary(db_session, actor)
    assert [r.id for r in data.upcoming] == expected
    assert len(data.recent) == 3
    for item in data.upcoming + data.recent:
        assert "Primary" in item.detail and item.href == "/workspace/records#record-" + item.id
    assert "Private note" not in data.model_dump_json()
    assert "Set up a device" in next(m.detail for m in data.metrics if m.key == "trackers")
