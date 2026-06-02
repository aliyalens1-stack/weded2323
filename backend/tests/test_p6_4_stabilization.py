"""
P6.6 Stabilization Pass — validates P6.4 provider-side governance mirror endpoints
+ no-regression smoke for critical existing flows.

New endpoints:
  GET /api/provider/freezes
  GET /api/provider/attribution/me

Run:
  pytest /app/backend/tests/test_p6_4_stabilization.py -v \
    --junitxml=/app/test_reports/pytest/p6_4_stabilization.xml
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://mobile-app-preview-197.preview.emergentagent.com").rstrip("/")

CREDS = {
    "admin": ("admin@autoservice.com", "Admin123!"),
    "customer": ("customer@test.com", "Customer123!"),
    "provider": ("provider@test.com", "Provider123!"),
    "inspector": ("inspector@autoservice.com", "Inspector123!"),
}


# ── fixtures ──────────────────────────────────────────────────────────

@pytest.fixture(scope="session")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


def _login(s, role):
    email, pw = CREDS[role]
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=20)
    assert r.status_code == 200, f"login {role} -> {r.status_code} {r.text[:300]}"
    data = r.json()
    tok = data.get("token") or data.get("accessToken") or data.get("access_token")
    assert tok, f"no token in login response for {role}: {data}"
    return tok


@pytest.fixture(scope="session")
def tokens(s):
    import time
    out = {}
    for i, role in enumerate(("admin", "customer", "provider", "inspector")):
        if i > 0:
            time.sleep(1.5)  # avoid /api/auth/login throttle (5/min per IP)
        last_err = None
        for attempt in range(5):
            try:
                out[role] = _login(s, role)
                last_err = None
                break
            except Exception as e:
                last_err = e
                # 429 throttle window can be up to ~12s
                time.sleep(4 + attempt * 3)
        if last_err is not None:
            out[role] = None
            import sys
            print(f"[WARN] login {role} failed after retries: {last_err}", file=sys.stderr)
    return out


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


# ── Phase 1: Critical health + no-regression ─────────────────────────

class TestNoRegression:
    def test_health_ok(self, s):
        r = s.get(f"{BASE_URL}/api/health", timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert body.get("db") == "connected", body

    def test_system_health_orchestrator(self, s):
        r = s.get(f"{BASE_URL}/api/system/health", timeout=15)
        assert r.status_code == 200, r.text[:300]
        body = r.json()
        # orchestratorAlive may be nested
        alive = body.get("orchestratorAlive")
        if alive is None:
            # try nested location
            orch = body.get("orchestrator") or {}
            alive = orch.get("alive") if isinstance(orch, dict) else None
        assert alive is True, f"orchestrator not alive: {body}"

    def test_cities_listing(self, s):
        r = s.get(f"{BASE_URL}/api/cities", timeout=15)
        assert r.status_code == 200
        data = r.json()
        items = data if isinstance(data, list) else (data.get("items") or data.get("cities") or [])
        names = []
        for c in items:
            if isinstance(c, dict):
                names.append(c.get("name") or c.get("city") or c.get("slug"))
            else:
                names.append(c)
        names_lower = [str(n).lower() for n in names if n]
        for expected in ("berlin", "hamburg"):
            assert expected in names_lower, f"missing {expected} in cities {names_lower}"
        # accept either 'munich' or 'münchen'
        assert any("munich" in n or "münch" in n for n in names_lower), f"missing munich: {names_lower}"
        # accept 'frankfurt' or 'frankfurt am main'
        assert any("frankfurt" in n for n in names_lower), f"missing frankfurt: {names_lower}"

    @pytest.mark.parametrize("role", ["admin", "customer", "provider", "inspector"])
    def test_login_each_role(self, s, tokens, role):
        tok = tokens.get(role)
        assert tok, f"login {role} failed (token None) — check rate-limit or seed"
        # Use token to call /me
        r = s.get(f"{BASE_URL}/api/auth/me", headers=_auth(tok), timeout=15)
        assert r.status_code == 200, r.text[:300]
        body = r.json()
        user = body.get("user") or body
        assert user.get("role") or user.get("accountKind") or user.get("kind"), f"missing role in /me {body}"

    def test_login_bad_password(self, s, tokens):
        # tokens dependency forces the session fixture to materialize first
        # so this bad-attempt doesn't poison the rate-limit window.
        import time
        time.sleep(3)
        r = s.post(f"{BASE_URL}/api/auth/login",
                   json={"email": CREDS["admin"][0], "password": "WRONG_PASSWORD_xxx"}, timeout=15)
        assert r.status_code in (401, 403), r.status_code

    def test_marketplace_feed(self, s, tokens):
        tok = tokens.get("customer") or tokens.get("provider")
        headers = _auth(tok) if tok else {}
        r = s.get(f"{BASE_URL}/api/marketplace/feed", headers=headers, timeout=20)
        assert r.status_code == 200, r.text[:300]
        data = r.json()
        # Must be a list or contain items
        assert isinstance(data, (list, dict))


# ── Phase 2: P6.4 — /api/provider/freezes ────────────────────────────

class TestProviderFreezes:
    EP = "/api/provider/freezes"

    def test_unauthenticated_401(self, s):
        r = s.get(f"{BASE_URL}{self.EP}", timeout=15)
        assert r.status_code in (401, 403), r.status_code

    def test_bad_token_401(self, s):
        r = s.get(f"{BASE_URL}{self.EP}",
                  headers={"Authorization": "Bearer notarealtoken.xxx.yyy"}, timeout=15)
        assert r.status_code in (401, 403), r.status_code

    def test_valid_provider_initial_shape(self, s, tokens):
        tok = tokens.get("provider")
        assert tok, "provider token required"
        r = s.get(f"{BASE_URL}{self.EP}", headers=_auth(tok), timeout=15)
        assert r.status_code == 200, r.text[:400]
        body = r.json()
        for key in ("frozen", "platform", "payouts", "matching", "fetchedAt"):
            assert key in body, f"missing {key} in {body.keys()}"
        assert isinstance(body["frozen"], bool)
        assert isinstance(body["platform"], dict) and "frozen" in body["platform"]
        assert isinstance(body["payouts"], dict) and "frozen" in body["payouts"]
        # matching can be None or dict
        assert body["matching"] is None or isinstance(body["matching"], dict)

    def test_platform_freeze_mirror(self, s, tokens):
        admin_tok, prov_tok = tokens.get("admin"), tokens.get("provider")
        assert admin_tok and prov_tok
        # Freeze
        r = s.post(f"{BASE_URL}/api/admin/payments/freeze",
                   json={"reason": "stabilization-pass"}, headers=_auth(admin_tok), timeout=15)
        assert r.status_code in (200, 201, 204), f"admin freeze: {r.status_code} {r.text[:300]}"
        try:
            # Provider mirror reflects it
            r2 = s.get(f"{BASE_URL}/api/provider/freezes", headers=_auth(prov_tok), timeout=15)
            assert r2.status_code == 200, r2.text[:300]
            body = r2.json()
            assert body["platform"]["frozen"] is True, body["platform"]
            assert body["platform"].get("frozenReason") == "stabilization-pass", body["platform"]
            assert body["platform"].get("frozenAt"), "frozenAt missing"
            assert body["frozen"] is True
        finally:
            # Always unfreeze
            ur = s.post(f"{BASE_URL}/api/admin/payments/unfreeze",
                        json={}, headers=_auth(admin_tok), timeout=15)
            assert ur.status_code in (200, 201, 204), f"admin unfreeze: {ur.status_code} {ur.text[:300]}"
        # Confirm cleared
        r3 = s.get(f"{BASE_URL}/api/provider/freezes", headers=_auth(prov_tok), timeout=15)
        assert r3.status_code == 200
        assert r3.json()["platform"]["frozen"] is False

    def test_matching_freeze_mirror(self, s, tokens):
        admin_tok, prov_tok = tokens.get("admin"), tokens.get("provider")
        assert admin_tok and prov_tok
        slug = "avtomaster-pro"
        # Freeze org
        r = s.post(f"{BASE_URL}/api/admin/provider-operations/{slug}/freeze",
                   json={"reason": "stabilization-pass-matching"},
                   headers=_auth(admin_tok), timeout=15)
        if r.status_code == 404:
            pytest.skip(f"org slug {slug} not present in substrate")
        assert r.status_code in (200, 201, 204), f"matching freeze: {r.status_code} {r.text[:300]}"
        try:
            r2 = s.get(f"{BASE_URL}/api/provider/freezes", headers=_auth(prov_tok), timeout=15)
            assert r2.status_code == 200
            body = r2.json()
            # provider@test.com may NOT be linked to avtomaster-pro — that's fine,
            # but if matching is non-null we expect to see the freeze reflected when slug matches.
            matching = body.get("matching")
            if matching and matching.get("orgSlug") == slug:
                assert matching["frozen"] is True, matching
                assert matching.get("orgSlug") == slug
            else:
                # Provider not linked to this org — verify by hitting admin cards endpoint
                ac = s.get(f"{BASE_URL}/api/admin/provider-operations/cards",
                           headers=_auth(admin_tok), timeout=15)
                assert ac.status_code == 200
                cards = ac.json() if isinstance(ac.json(), list) else ac.json().get("items", [])
                hit = [c for c in cards if c.get("slug") == slug]
                assert hit and hit[0].get("frozenByAdmin") is True, f"admin freeze not reflected in cards: {hit}"
        finally:
            ur = s.post(f"{BASE_URL}/api/admin/provider-operations/{slug}/unfreeze",
                        json={}, headers=_auth(admin_tok), timeout=15)
            assert ur.status_code in (200, 201, 204), f"matching unfreeze: {ur.status_code} {ur.text[:300]}"


# ── Phase 3: P6.4 — /api/provider/attribution/me ─────────────────────

class TestProviderAttribution:
    EP = "/api/provider/attribution/me"

    def test_unauthenticated_401(self, s):
        r = s.get(f"{BASE_URL}{self.EP}", timeout=15)
        assert r.status_code in (401, 403)

    @pytest.mark.parametrize("role", ["provider", "inspector"])
    def test_valid_token_shape(self, s, tokens, role):
        tok = tokens.get(role)
        if not tok:
            pytest.skip(f"{role} token unavailable")
        r = s.get(f"{BASE_URL}{self.EP}", headers=_auth(tok), timeout=20)
        assert r.status_code == 200, r.text[:400]
        body = r.json()
        # required keys
        for key in ("windowDays", "fetchedAt", "funnel", "channels", "topRequests"):
            assert key in body, f"missing {key}"
        assert body["windowDays"] == 30
        funnel = body["funnel"]
        for fk in ("exposed", "opened", "bid", "won", "completed"):
            assert fk in funnel and isinstance(funnel[fk], int), f"funnel.{fk} bad: {funnel}"
        assert isinstance(body["channels"], list)
        assert isinstance(body["topRequests"], list)
        assert len(body["topRequests"]) <= 5

    def test_window_days_param(self, s, tokens):
        tok = tokens.get("provider")
        assert tok
        r = s.get(f"{BASE_URL}{self.EP}", params={"window_days": 7},
                  headers=_auth(tok), timeout=20)
        assert r.status_code == 200
        assert r.json().get("windowDays") == 7

    def test_window_days_clamped(self, s, tokens):
        tok = tokens.get("provider")
        assert tok
        r = s.get(f"{BASE_URL}{self.EP}", params={"window_days": 9999},
                  headers=_auth(tok), timeout=20)
        assert r.status_code == 200
        assert r.json().get("windowDays") == 365

    def test_channel_source_vocabulary(self, s, tokens):
        tok = tokens.get("provider")
        assert tok
        r = s.get(f"{BASE_URL}{self.EP}", headers=_auth(tok), timeout=20)
        assert r.status_code == 200
        allowed = {"marketplace", "quick_request", "pre_engagement", "boost", "direct"}
        for ch in r.json().get("channels", []):
            assert ch.get("source") in allowed, f"bad source: {ch}"


# ── Phase 4: Admin governance write paths — non-admin rejected ───────

class TestAdminGovernanceAuth:
    ADMIN_PATHS = [
        ("POST", "/api/admin/payments/freeze", {"reason": "test"}),
        ("POST", "/api/admin/payments/unfreeze", {}),
        ("POST", "/api/admin/provider-operations/avtomaster-pro/freeze", {"reason": "test"}),
        ("POST", "/api/admin/provider-operations/avtomaster-pro/unfreeze", {}),
    ]

    @pytest.mark.parametrize("method,path,body", ADMIN_PATHS)
    def test_unauthenticated_rejected(self, s, method, path, body):
        r = s.request(method, f"{BASE_URL}{path}", json=body, timeout=15)
        assert r.status_code in (401, 403), f"{path} unauth -> {r.status_code}"

    @pytest.mark.parametrize("method,path,body", ADMIN_PATHS)
    def test_non_admin_rejected(self, s, tokens, method, path, body):
        tok = tokens.get("provider") or tokens.get("customer")
        assert tok
        r = s.request(method, f"{BASE_URL}{path}", json=body,
                      headers=_auth(tok), timeout=15)
        assert r.status_code in (401, 403), f"{path} non-admin -> {r.status_code}: {r.text[:200]}"

    def test_admin_can_call(self, s, tokens):
        tok = tokens.get("admin")
        assert tok
        # Freeze + immediate unfreeze, full round-trip
        r1 = s.post(f"{BASE_URL}/api/admin/payments/freeze",
                    json={"reason": "auth-roundtrip"}, headers=_auth(tok), timeout=15)
        assert r1.status_code in (200, 201, 204)
        r2 = s.post(f"{BASE_URL}/api/admin/payments/unfreeze",
                    json={}, headers=_auth(tok), timeout=15)
        assert r2.status_code in (200, 201, 204)

    def test_admin_provider_payouts_freeze(self, s, tokens):
        """freeze-provider/{id} — test against provider's user id."""
        admin_tok = tokens.get("admin")
        prov_tok = tokens.get("provider")
        assert admin_tok and prov_tok
        me = s.get(f"{BASE_URL}/api/auth/me", headers=_auth(prov_tok), timeout=15).json()
        user = me.get("user") or me
        pid = user.get("id") or user.get("_id") or user.get("userId")
        if not pid:
            pytest.skip("can't extract provider id from /auth/me")
        # Non-admin rejected
        rn = s.post(f"{BASE_URL}/api/admin/payments/freeze-provider/{pid}",
                    json={"reason": "non-admin"}, headers=_auth(prov_tok), timeout=15)
        assert rn.status_code in (401, 403), f"non-admin allowed: {rn.status_code}"
        # Admin allowed
        r = s.post(f"{BASE_URL}/api/admin/payments/freeze-provider/{pid}",
                   json={"reason": "auth-roundtrip"}, headers=_auth(admin_tok), timeout=15)
        assert r.status_code in (200, 201, 204, 404), f"admin freeze-provider: {r.status_code} {r.text[:200]}"
        # Cleanup
        s.post(f"{BASE_URL}/api/admin/payments/unfreeze-provider/{pid}",
               json={}, headers=_auth(admin_tok), timeout=15)
