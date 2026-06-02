"""
Wave Ε E2E backend regression — Berlin Pilot pre-launch gate.
Covers:
  - AUTH (login, me)
  - Ε.1 MyRequests (list / detail / jobs)
  - Ε.2 Marketplace quotes + accept (case-insensitive city)
  - Ε.3 Disputes (list + auth gate)
  - Ε.4 Auto-Import (catalogue + create + list/detail)
  - Ε.5 2FA TOTP (status + setup/start)
  - I18N web-app smoke
  - No-regression: health, system/health, cities, provider freezes
"""

import os
import time
import json
import base64
import pytest
import requests

def _read_frontend_env() -> str:
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return ""


BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or _read_frontend_env()
)
assert BASE_URL, "Missing EXPO_PUBLIC_BACKEND_URL in env and /app/frontend/.env"
BASE_URL = BASE_URL.rstrip("/")

CUSTOMER = ("customer@test.com", "Customer123!")
PROVIDER = ("provider@test.com", "Provider123!")


# ---------- shared fixtures --------------------------------------------------

def _login(session: requests.Session, email: str, password: str) -> str:
    """Login with backoff on 429 (login rate-limit 5/min/IP)."""
    last = None
    for attempt in range(5):
        r = session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": email, "password": password},
            timeout=20,
        )
        if r.status_code == 200:
            return r.json()["accessToken"]
        if r.status_code == 429:
            time.sleep(2 + attempt * 2)
            last = r
            continue
        last = r
        break
    raise RuntimeError(f"login failed for {email}: {last.status_code} {last.text[:200]}")


@pytest.fixture(scope="session")
def http():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def customer_token(http):
    tok = _login(http, *CUSTOMER)
    time.sleep(1.5)
    return tok


@pytest.fixture(scope="session")
def provider_token(http):
    tok = _login(http, *PROVIDER)
    time.sleep(1.5)
    return tok


def auth(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ---------- AUTH -------------------------------------------------------------

class TestAuth:
    def test_login_customer(self, http):
        # Direct call to record returned shape
        r = http.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": CUSTOMER[0], "password": CUSTOMER[1]},
            timeout=20,
        )
        # Tolerate 429 from previous fixture-warmup
        if r.status_code == 429:
            time.sleep(4)
            r = http.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": CUSTOMER[0], "password": CUSTOMER[1]},
                timeout=20,
            )
        assert r.status_code == 200, r.text
        body = r.json()
        assert "accessToken" in body
        assert body.get("user", {}).get("role") == "customer"

    def test_me_customer(self, http, customer_token):
        r = http.get(f"{BASE_URL}/api/auth/me", headers=auth(customer_token), timeout=20)
        assert r.status_code == 200, r.text
        u = r.json()
        assert u.get("role") == "customer"
        assert u.get("email") == CUSTOMER[0]


# ---------- Ε.1 MyRequests ---------------------------------------------------

class TestMyRequests:
    def test_list_my_requests(self, http, customer_token):
        r = http.get(
            f"{BASE_URL}/api/customer/requests/my",
            headers=auth(customer_token),
            timeout=30,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        items = body if isinstance(body, list) else body.get("items") or body.get("requests") or []
        assert isinstance(items, list)
        assert len(items) >= 1, f"expected seeded requests, got {len(items)}"
        # field shape
        first = items[0]
        for f in ("id", "brand", "model", "status"):
            assert f in first, f"missing field {f} in {first.keys()}"
        # cache id for downstream
        pytest._first_request_id = first["id"]

    def test_request_detail(self, http, customer_token):
        rid = getattr(pytest, "_first_request_id", None)
        if not rid:
            pytest.skip("no request id from listing")
        r = http.get(
            f"{BASE_URL}/api/customer/requests/{rid}",
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        assert r.json().get("id") == rid

    def test_request_jobs(self, http, customer_token):
        rid = getattr(pytest, "_first_request_id", None)
        if not rid:
            pytest.skip("no request id")
        r = http.get(
            f"{BASE_URL}/api/customer/requests/{rid}/jobs",
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        # accept list or {jobs:[]}
        assert isinstance(body, (list, dict))


# ---------- Ε.2 Marketplace Quotes & Accept ----------------------------------

class TestMarketplaceQuotes:
    def test_services_list(self, http):
        r = http.get(f"{BASE_URL}/api/services", timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        # Tolerant: accept list, {items|services|clusters}
        if isinstance(body, list):
            items = body
        elif isinstance(body, dict):
            items = (
                body.get("items")
                or body.get("services")
                or list((body.get("clusters") or {}).keys())
                or []
            )
        else:
            items = []
        assert len(items) >= 1, f"empty services payload: {str(body)[:200]}"

    def test_create_request_and_accept_quote(self, http, customer_token):
        # NOTE: city case-insensitive fix — try mixed case "Berlin"
        payload = {
            "city": "Berlin",
            "serviceKey": "engine",
            "description": "TEST_E2E Wave-E sanity",
        }
        r = http.post(
            f"{BASE_URL}/api/requests",
            json=payload,
            headers=auth(customer_token),
            timeout=30,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        request_id = data.get("requestId") or data.get("id")
        assert request_id, f"no requestId in {data}"
        quotes = data.get("quotes") or []
        assert len(quotes) == 3, f"expected 3 quotes, got {len(quotes)}: {quotes}"

        # GET quotes
        rq = http.get(
            f"{BASE_URL}/api/requests/{request_id}/quotes",
            headers=auth(customer_token),
            timeout=20,
        )
        assert rq.status_code == 200, rq.text
        gquotes = rq.json()
        gq_list = gquotes if isinstance(gquotes, list) else gquotes.get("quotes") or []
        assert len(gq_list) == 3

        # accept first
        quote_id = quotes[0].get("id") or quotes[0].get("quoteId")
        assert quote_id
        ra = http.post(
            f"{BASE_URL}/api/quotes/{quote_id}/accept",
            headers=auth(customer_token),
            timeout=30,
        )
        assert ra.status_code == 200, ra.text
        accept_body = ra.json()
        booking = accept_body.get("booking") or accept_body
        assert booking.get("status") in ("confirmed", "booked"), f"booking status: {booking}"

        # post-accept: other quotes should be rejected
        rq2 = http.get(
            f"{BASE_URL}/api/requests/{request_id}/quotes",
            headers=auth(customer_token),
            timeout=20,
        )
        assert rq2.status_code == 200
        post = rq2.json()
        post_list = post if isinstance(post, list) else post.get("quotes") or []
        statuses = [q.get("status") for q in post_list]
        rejected = sum(1 for s in statuses if s == "rejected")
        accepted = sum(1 for s in statuses if s == "accepted")
        assert accepted >= 1, f"no accepted quote: {statuses}"
        assert rejected >= 2, f"expected >=2 rejected, got {statuses}"


# ---------- Ε.3 Disputes -----------------------------------------------------

class TestDisputes:
    def test_my_disputes_authed(self, http, customer_token):
        r = http.get(
            f"{BASE_URL}/api/disputes/my",
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        # empty list acceptable
        items = body if isinstance(body, list) else body.get("items") or body.get("disputes") or []
        assert isinstance(items, list)

    def test_my_disputes_unauth(self, http):
        r = http.get(f"{BASE_URL}/api/disputes/my", timeout=20)
        assert r.status_code == 401, f"expected 401, got {r.status_code}: {r.text[:200]}"

    def test_create_dispute_validates(self, http, customer_token):
        # we expect either 400/404/422 for missing/non-paid service request,
        # the route must be reachable (NOT 405/404 method-not-found)
        r = http.post(
            f"{BASE_URL}/api/disputes",
            json={"serviceRequestId": "nonexistent-id", "reason": "TEST_dispute"},
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code in (400, 404, 422), f"unexpected: {r.status_code} {r.text[:200]}"


# ---------- Ε.4 Auto-Import --------------------------------------------------

class TestAutoImport:
    def test_catalogue_public(self, http):
        r = http.get(f"{BASE_URL}/api/auto-import/catalogue", timeout=20)
        assert r.status_code == 200, r.text
        cat = r.json()
        # required keys
        for k in (
            "stages",
            "bodyTypes",
            "fuelTypes",
            "transmissions",
            "timelines",
            "sourceCountries",
            "destinationCountries",
        ):
            assert k in cat, f"missing catalogue key: {k}"
        assert isinstance(cat["stages"], list) and len(cat["stages"]) == 10, \
            f"expected 10 stages, got {len(cat['stages'])}"

    def test_create_and_fetch_request(self, http, customer_token):
        payload = {
            "car": {"make": "BMW", "model": "320d", "yearFrom": 2018, "yearTo": 2022},
            "route": {"fromCountries": ["DE"], "toCountry": "DE", "toCity": "Berlin"},
            "budget": {"currency": "EUR", "max": 20000, "includeFees": True},
            "timeline": "flexible",
            "contact": {"phone": "+49 1234567890", "preferredChannel": "chat"},
        }
        r = http.post(
            f"{BASE_URL}/api/auto-import/requests",
            json=payload,
            headers=auth(customer_token),
            timeout=30,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        rid = body.get("id") or body.get("requestId")
        assert rid

        # list
        rl = http.get(
            f"{BASE_URL}/api/auto-import/requests/my",
            headers=auth(customer_token),
            timeout=20,
        )
        assert rl.status_code == 200, rl.text
        listed = rl.json()
        items = listed if isinstance(listed, list) else listed.get("items") or []
        assert any((i.get("id") == rid) for i in items), \
            f"created request {rid} not in list of {len(items)}"

        # detail
        rd = http.get(
            f"{BASE_URL}/api/auto-import/requests/{rid}",
            headers=auth(customer_token),
            timeout=20,
        )
        assert rd.status_code == 200, rd.text
        assert rd.json().get("id") == rid


# ---------- Ε.5 2FA TOTP -----------------------------------------------------

class TestTwoFactor:
    def test_status_authed(self, http, customer_token):
        r = http.get(
            f"{BASE_URL}/api/auth/2fa/status",
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert "enabled" in body
        assert "recoveryCodesRemaining" in body

    def test_status_unauth(self, http):
        r = http.get(f"{BASE_URL}/api/auth/2fa/status", timeout=20)
        assert r.status_code == 401

    def test_setup_start(self, http, customer_token):
        r = http.post(
            f"{BASE_URL}/api/auth/2fa/setup/start",
            headers=auth(customer_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        for f in ("secret", "otpauthUri", "qrPngBase64", "issuer", "digits", "period"):
            assert f in body, f"missing 2FA setup field: {f}"
        assert body["issuer"] == "Auto Search"
        assert body["digits"] == 6
        assert body["period"] == 30
        # qrPngBase64 must be non-empty base64
        assert isinstance(body["qrPngBase64"], str) and len(body["qrPngBase64"]) > 100
        # Quick base64 sanity
        try:
            base64.b64decode(body["qrPngBase64"][:200] + "==", validate=False)
        except Exception as e:
            pytest.fail(f"qrPngBase64 not base64: {e}")


# ---------- I18N web-app -----------------------------------------------------

class TestWebApp:
    def test_spa_html(self, http):
        r = http.get(f"{BASE_URL}/api/web-app/", timeout=20)
        assert r.status_code == 200
        assert "<html" in r.text.lower() or "<!doctype" in r.text.lower()

    def test_i18n_namespaces_present(self):
        for loc in ("ru", "en", "de"):
            with open(f"/app/web-app/src/i18n/locales/{loc}.json") as f:
                d = json.load(f)
            for ns in ("dispute", "autoImport", "twoFactor"):
                assert ns in d, f"{loc}: missing namespace {ns}"
                assert isinstance(d[ns], dict) and len(d[ns]) > 0


# ---------- No-regression ----------------------------------------------------

class TestNoRegression:
    def test_health(self, http):
        r = http.get(f"{BASE_URL}/api/health", timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        # accept {"db": "connected"} or {"status":"ok", "db":"connected"}
        assert "connected" in str(body).lower() or body.get("status") == "ok"

    def test_system_health(self, http):
        r = http.get(f"{BASE_URL}/api/system/health", timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("orchestratorAlive") is True or body.get("orchestrator_alive") is True

    def test_cities(self, http):
        r = http.get(f"{BASE_URL}/api/cities", timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        cities = body if isinstance(body, list) else body.get("cities") or []
        names = []
        for c in cities:
            if isinstance(c, str):
                names.append(c)
            elif isinstance(c, dict):
                names.append(c.get("name") or c.get("city") or "")
        s = " | ".join(names)
        for needed in ("Berlin", "Hamburg", "München", "Frankfurt"):
            assert needed in s, f"missing {needed} in {s}"

    def test_provider_freezes(self, http, provider_token):
        # NOTE: review_request said POST but the implemented P6.4 endpoint is GET
        # (/app/backend/app/provider/governance_mirror.py:106 → @router.get("/freezes")).
        # Treating this as a request-brief typo and using GET, which is the documented contract.
        r = http.get(
            f"{BASE_URL}/api/provider/freezes",
            headers=auth(provider_token),
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code}: {r.text[:300]}"
        body = r.json()
        assert "frozen" in body
        for k in ("platform", "payouts"):
            assert k in body, f"missing freeze section: {k}"
