"""Wave 3 — Provider Operations Center backend tests.

Covers app.admin.provider_operations endpoints + regression on Wave1/Wave2
admin endpoints and auth gate.
"""
from __future__ import annotations

import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL", "http://localhost:8001").rstrip("/")
ADMIN_EMAIL = "admin@autoservice.com"
ADMIN_PASSWORD = "Admin123!"

VALID_STATUSES = {"healthy", "slow", "dead", "overloaded"}


@pytest.fixture(scope="module")
def admin_token() -> str:
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    token = r.json().get("accessToken")
    assert token, "no accessToken in login response"
    return token


@pytest.fixture(scope="module")
def auth_headers(admin_token: str) -> dict:
    return {"Authorization": f"Bearer {admin_token}"}


# ────────────────────────────── auth gate ──────────────────────────────

class TestAuthGate:
    @pytest.mark.parametrize(
        "method,path",
        [
            ("GET", "/api/admin/provider-operations/cards"),
            ("GET", "/api/admin/provider-operations/topology"),
            ("POST", "/api/admin/provider-operations/some-slug/freeze"),
            ("POST", "/api/admin/provider-operations/some-slug/unfreeze"),
        ],
    )
    def test_requires_bearer(self, method, path):
        r = requests.request(method, f"{BASE_URL}{path}", timeout=10)
        assert r.status_code in (401, 403), f"{method} {path} -> {r.status_code} (expected 401/403)"


# ────────────────────────────── cards endpoint ─────────────────────────

class TestProviderCards:
    def test_default(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards",
            headers=auth_headers,
            timeout=20,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data.get("cards"), list)
        assert isinstance(data.get("count"), int)
        assert data["count"] == len(data["cards"])
        assert "filters" in data
        f = data["filters"]
        assert set(f.keys()) >= {"status", "city", "search"}

    def test_card_shape_and_status_rules(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=200",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200, r.text
        cards = r.json()["cards"]
        required = {
            "slug", "name", "city", "status", "frozenByAdmin", "online", "verified",
            "ratingAvg", "reviewsCount", "activeJobs", "avgResponseMin",
            "acceptanceRate", "qualityScore", "patterns",
            "received", "opened", "started", "submitted", "completed",
            "openRate", "submitRate", "completionRate",
        }
        for c in cards:
            missing = required - set(c.keys())
            assert not missing, f"card missing keys {missing}: {c}"
            assert c["status"] in VALID_STATUSES, f"invalid status {c['status']}"
            assert isinstance(c["patterns"], list)
            assert isinstance(c["frozenByAdmin"], bool)
            # Deterministic _classify_status verification
            recv = c["received"]
            opened = c["opened"]
            avg_resp = c["avgResponseMin"]
            active = c["activeJobs"]
            if recv > 20 and (opened / recv if recv else 0) < 0.20:
                expected = "dead"
            elif active > 10:
                expected = "overloaded"
            elif avg_resp is not None and avg_resp > 30:
                expected = "slow"
            else:
                expected = "healthy"
            assert c["status"] == expected, (
                f"status mismatch for {c['slug']}: got {c['status']} expected {expected} "
                f"(recv={recv} opened={opened} avg_resp={avg_resp} active={active})"
            )

    def test_status_filter(self, auth_headers):
        for st in ("healthy", "slow", "dead", "overloaded", "all"):
            r = requests.get(
                f"{BASE_URL}/api/admin/provider-operations/cards?status={st}&limit=200",
                headers=auth_headers,
                timeout=30,
            )
            assert r.status_code == 200, r.text
            cards = r.json()["cards"]
            if st != "all":
                for c in cards:
                    assert c["status"] == st

    def test_city_filter(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?city=kyiv&limit=200",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200
        cards = r.json()["cards"]
        for c in cards:
            assert (c["city"] or "").lower() == "kyiv"

    def test_search_filter(self, auth_headers):
        # First fetch any card to get a real slug substring
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=5",
            headers=auth_headers,
            timeout=20,
        )
        cards = r.json()["cards"]
        if not cards:
            pytest.skip("no orgs in substrate")
        sample_slug = cards[0]["slug"]
        snippet = sample_slug[:4]
        r2 = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?search={snippet}&limit=200",
            headers=auth_headers,
            timeout=20,
        )
        assert r2.status_code == 200
        found = r2.json()["cards"]
        assert any(c["slug"] == sample_slug for c in found), \
            f"search for '{snippet}' didn't return seed slug {sample_slug}"

    def test_limit_validation(self, auth_headers):
        # out-of-range
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=0",
            headers=auth_headers,
            timeout=10,
        )
        assert r.status_code == 422
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=999",
            headers=auth_headers,
            timeout=10,
        )
        assert r.status_code == 422

    def test_limit_respected(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=2",
            headers=auth_headers,
            timeout=20,
        )
        assert r.status_code == 200
        assert len(r.json()["cards"]) <= 2


# ────────────────────────────── topology endpoint ──────────────────────

class TestTopology:
    def test_default_cities(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/topology",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert "asOf" in data
        rows = data["rows"]
        assert isinstance(rows, list)
        cities = [r["city"] for r in rows]
        assert cities == ["Berlin", "Hamburg", "Munich", "Frankfurt"]
        for row in rows:
            for k in ("total", "healthy", "slow", "dead", "overloaded",
                      "frozen", "openRequests", "noBidRequests"):
                assert k in row, f"row missing {k}: {row}"
                assert isinstance(row[k], int)
            # Sum of statuses + frozen should be <= total (frozen is exclusive)
            assert row["healthy"] + row["slow"] + row["dead"] + row["overloaded"] + row["frozen"] <= row["total"] + 1

    def test_custom_cities(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/topology?cities=Berlin,Kyiv",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200
        rows = r.json()["rows"]
        assert [row["city"] for row in rows] == ["Berlin", "Kyiv"]
        kyiv = next(r for r in rows if r["city"] == "Kyiv")
        # substrate note: 8 orgs in kyiv per agent context
        assert kyiv["total"] >= 1


# ────────────────────────────── freeze/unfreeze endpoints ──────────────

class TestFreezeUnfreeze:
    def _pick_slug(self, auth_headers) -> str:
        r = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?limit=5",
            headers=auth_headers,
            timeout=15,
        )
        cards = r.json().get("cards", [])
        if not cards:
            pytest.skip("no provider in substrate to test freeze/unfreeze")
        return cards[0]["slug"]

    def test_freeze_unknown_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/provider-operations/__TEST_does_not_exist__/freeze",
            headers=auth_headers, json={"reason": "test"}, timeout=10,
        )
        assert r.status_code == 404, r.text

    def test_unfreeze_unknown_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/provider-operations/__TEST_does_not_exist__/unfreeze",
            headers=auth_headers, timeout=10,
        )
        assert r.status_code == 404, r.text

    def test_freeze_then_unfreeze(self, auth_headers):
        slug = self._pick_slug(auth_headers)

        # Freeze
        r = requests.post(
            f"{BASE_URL}/api/admin/provider-operations/{slug}/freeze",
            headers=auth_headers,
            json={"reason": "TEST_wave3_smoke"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body == {"ok": True, "slug": slug, "frozen": True}

        # Verify frozenByAdmin=true via cards
        rc = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?search={slug}&limit=5",
            headers=auth_headers, timeout=15,
        )
        match = [c for c in rc.json()["cards"] if c["slug"] == slug]
        assert match and match[0]["frozenByAdmin"] is True

        # Unfreeze (cleanup)
        r2 = requests.post(
            f"{BASE_URL}/api/admin/provider-operations/{slug}/unfreeze",
            headers=auth_headers, timeout=15,
        )
        assert r2.status_code == 200, r2.text
        body2 = r2.json()
        assert body2 == {"ok": True, "slug": slug, "frozen": False}

        # Verify frozenByAdmin=false
        rc2 = requests.get(
            f"{BASE_URL}/api/admin/provider-operations/cards?search={slug}&limit=5",
            headers=auth_headers, timeout=15,
        )
        match2 = [c for c in rc2.json()["cards"] if c["slug"] == slug]
        assert match2 and match2[0]["frozenByAdmin"] is False


# ────────────────────────────── regression Wave1 + Wave2 ───────────────

class TestRegression:
    @pytest.mark.parametrize("path", [
        "/api/admin/dashboard",
        "/api/admin/bids",
        "/api/admin/auto-bid/decisions",
        "/api/admin/zones/operations",
        "/api/admin/boost/purchases",
        "/api/admin/payouts",
        "/api/admin/reviews",
    ])
    def test_endpoint_200(self, auth_headers, path):
        r = requests.get(f"{BASE_URL}{path}", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"{path} -> {r.status_code}: {r.text[:200]}"
        # Sanity: JSON response
        assert isinstance(r.json(), (dict, list))
