"""Wave 2 — Marketplace Supervision: backend regression + new endpoints.

Covers 4 new endpoints in app/admin/marketplace_oversight.py:
  GET /api/admin/bids
  GET /api/admin/auto-bid/decisions
  GET /api/admin/boost/purchases/{id}/chronology
  GET /api/admin/zones/operations

Plus regression on Sprint 22 endpoints in the same module + health/dashboard smoke.
"""
import os
import pytest
import requests

BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or os.environ.get("EXPO_PUBLIC_BACKEND_URL") or "https://mobile-app-dev-151.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = "admin@autoservice.com"
ADMIN_PASSWORD = "Admin123!"


@pytest.fixture(scope="session")
def admin_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=20,
    )
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text[:300]}"
    body = r.json()
    tok = body.get("accessToken") or body.get("access_token") or body.get("token")
    assert tok, f"no token in login response: {body}"
    return tok


@pytest.fixture(scope="session")
def auth_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


# ─────────────────────────── smoke / regression ───────────────────────────


class TestSmoke:
    def test_health(self):
        r = requests.get(f"{BASE_URL}/api/health", timeout=15)
        assert r.status_code == 200, r.text[:300]

    def test_admin_dashboard(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/dashboard", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"


class TestAuth:
    def test_admin_bids_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/admin/bids", timeout=15)
        assert r.status_code in (401, 403), f"expected 401/403 got {r.status_code}: {r.text[:200]}"

    def test_zones_operations_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/admin/zones/operations", timeout=15)
        assert r.status_code in (401, 403), f"expected 401/403 got {r.status_code}"


# ─────────────────────── Wave 2 — new endpoints ───────────────────────────


class TestAdminBidsFlat:
    """GET /api/admin/bids — flat cross-request bid audit"""

    def test_default(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/bids", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        body = r.json()
        for k in ("bids", "total", "limit", "skip", "filters"):
            assert k in body, f"missing key {k} in response: {list(body.keys())}"
        assert isinstance(body["bids"], list)
        assert isinstance(body["total"], int)
        assert body["limit"] == 50
        assert body["skip"] == 0
        # ensure mongo _id is not leaked raw
        for b in body["bids"]:
            assert "_id" not in b or isinstance(b.get("_id"), str), "_id must be serialised"

    def test_status_all(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/bids?status=all", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert body["filters"]["status"] == "all"

    @pytest.mark.parametrize("status", ["active", "accepted", "withdrawn", "expired", "suspicious"])
    def test_status_filters(self, auth_headers, status):
        r = requests.get(f"{BASE_URL}/api/admin/bids?status={status}&limit=10", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"status={status} -> {r.status_code} {r.text[:200]}"
        body = r.json()
        assert body["filters"]["status"] == status
        assert isinstance(body["bids"], list)

    def test_pagination_params(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/bids?limit=5&skip=0", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert b["limit"] == 5 and b["skip"] == 0
        assert len(b["bids"]) <= 5

    def test_provider_slug_filter(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/bids?provider_slug=does-not-exist-xyz", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert b["filters"]["provider_slug"] == "does-not-exist-xyz"
        assert b["bids"] == [] or all(
            (bid.get("providerSlug") == "does-not-exist-xyz" or bid.get("organizationSlug") == "does-not-exist-xyz")
            for bid in b["bids"]
        )

    def test_request_id_filter(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/bids?request_id=nonexistent-rid", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert b["filters"]["request_id"] == "nonexistent-rid"


class TestAutoBidDecisions:
    """GET /api/admin/auto-bid/decisions"""

    def test_default(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/auto-bid/decisions", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        body = r.json()
        for k in ("decisions", "total", "rulesActive", "rulesTotal"):
            assert k in body, f"missing key {k}: {list(body.keys())}"
        assert isinstance(body["decisions"], list)
        assert isinstance(body["total"], int)
        assert isinstance(body["rulesActive"], int)
        assert isinstance(body["rulesTotal"], int)

    @pytest.mark.parametrize("outcome", ["all", "applied", "won", "lost", "skipped"])
    def test_outcome_filters(self, auth_headers, outcome):
        r = requests.get(f"{BASE_URL}/api/admin/auto-bid/decisions?outcome={outcome}", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"outcome={outcome} -> {r.status_code} {r.text[:200]}"
        body = r.json()
        assert isinstance(body["decisions"], list)

    def test_provider_slug_filter(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/auto-bid/decisions?provider_slug=does-not-exist", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert body["decisions"] == []


class TestBoostChronology:
    """GET /api/admin/boost/purchases/{id}/chronology"""

    def test_not_found(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/boost/purchases/nonexistent-purchase-zzz/chronology",
            headers=auth_headers,
            timeout=20,
        )
        assert r.status_code == 404, f"expected 404, got {r.status_code}: {r.text[:200]}"

    def test_existing_if_any(self, auth_headers):
        purchases = requests.get(f"{BASE_URL}/api/admin/boost/purchases?limit=1", headers=auth_headers, timeout=20)
        assert purchases.status_code == 200
        body = purchases.json()
        items = body.get("purchases", [])
        if not items:
            pytest.skip("no boost purchases seeded — substrate empty")
        pid = items[0].get("id") or items[0].get("_id")
        assert pid, "purchase missing id"
        r = requests.get(f"{BASE_URL}/api/admin/boost/purchases/{pid}/chronology", headers=auth_headers, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        b = r.json()
        assert "purchase" in b
        assert "events" in b and isinstance(b["events"], list)


class TestZoneOperations:
    """GET /api/admin/zones/operations"""

    def test_default_cities(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/zones/operations", headers=auth_headers, timeout=30)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        body = r.json()
        assert "rows" in body and "asOf" in body
        assert isinstance(body["rows"], list)
        # default 4 cities
        assert len(body["rows"]) == 4
        names = {row["city"] for row in body["rows"]}
        assert {"Berlin", "Hamburg", "München", "Frankfurt"} <= names

        for row in body["rows"]:
            for k in (
                "city", "openRequests", "matched", "noBids", "noBidsPct",
                "activeProviders", "deadProviders", "avgResponseMin", "healthScore",
            ):
                assert k in row, f"missing {k} in row {row}"
            assert isinstance(row["openRequests"], int)
            assert isinstance(row["matched"], int)
            assert isinstance(row["noBids"], int)
            assert isinstance(row["activeProviders"], int)
            assert isinstance(row["deadProviders"], int)
            assert row["healthScore"] in ("dead", "weak", "ok", "healthy")
            assert 0.0 <= row["noBidsPct"] <= 100.0

    def test_custom_cities(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/zones/operations?cities=Berlin,Hamburg",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200
        b = r.json()
        assert len(b["rows"]) == 2
        assert {row["city"] for row in b["rows"]} == {"Berlin", "Hamburg"}


# ─────────────────── Sprint 22 regression (pre-existing) ──────────────────


class TestSprint22Regression:
    def test_provider_bids(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/provider/mobile-app-dev-151/bids",
            headers=auth_headers,
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        b = r.json()
        assert "bids" in b and "total" in b and "providerSlug" in b

    def test_request_bids(self, auth_headers):
        # use a fake rid — should still return 200 with empty bids
        r = requests.get(
            f"{BASE_URL}/api/admin/service-requests/fake-rid-xyz/bids",
            headers=auth_headers,
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        b = r.json()
        assert "bids" in b and "count" in b

    def test_force_withdraw_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/service-requests/fake-rid/bids/fake-bid/withdraw",
            headers=auth_headers,
            json={"reason": "test"},
            timeout=20,
        )
        assert r.status_code == 404

    def test_quick_request_list(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/quick-request?limit=5", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert "requests" in b and "total" in b

    def test_boost_purchases_list(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/boost/purchases?limit=5", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert "purchases" in b and "total" in b

    def test_boost_rules_list(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/admin/boost/rules?limit=5", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        b = r.json()
        assert "rules" in b and "total" in b

    def test_boost_disable_provider(self, auth_headers):
        # idempotent — should succeed even if provider has zero rules
        r = requests.post(
            f"{BASE_URL}/api/admin/boost/mobile-app-dev-151/disable",
            headers=auth_headers,
            json={"reason": "test_regression"},
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        b = r.json()
        assert b.get("ok") is True
        assert "rulesAffected" in b

    def test_boost_refund_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/boost/purchases/nonexistent-zzz/refund",
            headers=auth_headers,
            json={"reason": "test"},
            timeout=20,
        )
        assert r.status_code == 404

    def test_zone_auction_get(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/zones/berlin/auction", headers=auth_headers, timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        b = r.json()
        for k in ("zone", "auction", "bids", "recentCharges"):
            assert k in b

    def test_zone_auction_force_resolve_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/zones/nonexistent-zone-zzz/auction/force-resolve",
            headers=auth_headers,
            json={"reason": "test"},
            timeout=20,
        )
        assert r.status_code == 404
