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
        assert_summary(db_session, role, seeded, response.json())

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
