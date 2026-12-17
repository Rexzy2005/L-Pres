"""Workspace summaries compared with independent SQL on the CI database."""

from tests_ilms.dashboard_fixture import PASSWORD, assert_summary, seed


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
