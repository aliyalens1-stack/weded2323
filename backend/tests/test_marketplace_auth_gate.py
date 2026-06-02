"""Service Marketplace - auth gate & public feed regression tests.

Covers:
 - POST /api/service-requests guest -> 401
 - POST /api/service-requests authed customer -> 200
 - GET /api/marketplace/feed -> 200 public
 - GET /api/marketplace/feed/stats -> 200 public
 - GET /api/marketplace/categories -> 200 public
 - GET /api/service-requests/me guest -> 401
 - GET /api/service-requests/me authed -> 200
 - Budget min/max swap when min>max (no crash)
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://mobile-launch-v1.preview.emergentagent.com").rstrip("/")
CUSTOMER_EMAIL = "customer@test.com"
CUSTOMER_PASSWORD = "Customer123!"


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def customer_token(session):
    r = session.post(f"{BASE_URL}/api/auth/login", json={
        "email": CUSTOMER_EMAIL,
        "password": CUSTOMER_PASSWORD,
    }, timeout=30)
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text}"
    data = r.json()
    token = data.get("accessToken") or data.get("token") or data.get("access_token") or (data.get("data") or {}).get("token")
    assert token, f"No token in login response: {data}"
    return token


# ── Public feed ────────────────────────────────────────────────────────
class TestPublicFeed:
    def test_feed_public(self, session):
        r = session.get(f"{BASE_URL}/api/marketplace/feed", timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "items" in body
        assert isinstance(body["items"], list)

    def test_feed_stats_public(self, session):
        r = session.get(f"{BASE_URL}/api/marketplace/feed/stats", timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "openRequests" in body
        assert isinstance(body.get("byCategory", {}), dict)

    def test_categories_public(self, session):
        r = session.get(f"{BASE_URL}/api/marketplace/categories", timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "categories" in body
        assert len(body["categories"]) >= 1


# ── Auth gate ──────────────────────────────────────────────────────────
class TestAuthGate:
    def test_create_request_guest_401(self, session):
        r = session.post(f"{BASE_URL}/api/service-requests", json={
            "category": "repair",
            "description": "TEST guest blocked description text",
            "city": "berlin",
            "urgency": "normal",
        }, timeout=30)
        assert r.status_code == 401, f"Expected 401 for guest, got {r.status_code}: {r.text}"

    def test_me_guest_401(self, session):
        r = session.get(f"{BASE_URL}/api/service-requests/me", timeout=30)
        assert r.status_code == 401, f"Expected 401 for guest, got {r.status_code}: {r.text}"

    def test_me_authed_200(self, session, customer_token):
        r = session.get(
            f"{BASE_URL}/api/service-requests/me",
            headers={"Authorization": f"Bearer {customer_token}"},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert "requests" in body and isinstance(body["requests"], list)


# ── Create authed + budget swap ────────────────────────────────────────
class TestCreateAuthed:
    created_ids = []

    def test_create_request_authed_200(self, session, customer_token):
        r = session.post(
            f"{BASE_URL}/api/service-requests",
            headers={"Authorization": f"Bearer {customer_token}"},
            json={
                "category": "repair",
                "title": "TEST_marketplace_auth_gate",
                "description": "TEST description longer than 5 chars for marketplace auth gate validation",
                "city": "berlin",
                "urgency": "normal",
                "budget": {"min": 100, "max": 500, "currency": "EUR"},
            },
            timeout=30,
        )
        assert r.status_code == 200, f"{r.status_code}: {r.text}"
        data = r.json()
        req = data.get("request") or {}
        assert req.get("id"), f"No id in response: {data}"
        TestCreateAuthed.created_ids.append(req["id"])

        # Verify it shows up in /me
        r2 = session.get(
            f"{BASE_URL}/api/service-requests/me",
            headers={"Authorization": f"Bearer {customer_token}"},
            timeout=30,
        )
        assert r2.status_code == 200
        ids = [it.get("id") for it in r2.json().get("requests", [])]
        assert req["id"] in ids, "Created request not in /me feed"

    def test_create_budget_swapped_no_crash(self, session, customer_token):
        # min=200, max=50 → either swap or 400; either way no 500
        r = session.post(
            f"{BASE_URL}/api/service-requests",
            headers={"Authorization": f"Bearer {customer_token}"},
            json={
                "category": "repair",
                "title": "TEST_budget_swap",
                "description": "TEST swap budget validation longer than 5 chars",
                "city": "berlin",
                "urgency": "normal",
                "budget": {"min": 200, "max": 50, "currency": "EUR"},
            },
            timeout=30,
        )
        assert r.status_code == 200, f"Expected 200 with server-side swap, got {r.status_code}: {r.text}"
        req = r.json().get("request") or {}
        if req.get("id"):
            TestCreateAuthed.created_ids.append(req["id"])
        b = req.get("budget") or {}
        assert b.get("min") is not None and b.get("max") is not None, f"budget missing min/max: {b}"
        assert b["min"] <= b["max"], f"min>max not normalized: {b}"
        assert b["min"] == 50 and b["max"] == 200, f"Expected swapped {{min:50,max:200}}, got {b}"


# ── Cleanup ────────────────────────────────────────────────────────────
@pytest.fixture(scope="module", autouse=True)
def _cleanup(session, customer_token):
    yield
    for rid in TestCreateAuthed.created_ids:
        try:
            session.post(
                f"{BASE_URL}/api/service-requests/{rid}/cancel",
                headers={"Authorization": f"Bearer {customer_token}"},
                timeout=15,
            )
        except Exception:
            pass
