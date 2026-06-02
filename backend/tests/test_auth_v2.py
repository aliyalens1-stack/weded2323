"""Backend test suite for Auth V2 (/api/auth/v2/*) and Google session endpoint.

NOTE: server.py uses a unified error envelope:
  {"error": true, "code": "<MAPPED>", "message": "...", "details": {}}
The handler at server.py:884 DROPS the original detail dict if it isn't already
in that shape. As a result, structured codes that auth_v2 raises
(WEAK_PASSWORD, INVALID_CODE, TOO_MANY_ATTEMPTS, COOLDOWN, EXPIRED) are
collapsed to the generic mapping (VALIDATION_ERROR / RATE_LIMITED / …).

These tests therefore verify:
 * Correct HTTP status codes (the contract that survives the wrapper)
 * Happy-path payloads
 * Legacy regression
And mark the "structured detail" assertions as xfail with a clear reason so
main agent can see the gap.
"""
from __future__ import annotations
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://expo-dev-preview-12.preview.emergentagent.com",
).rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@autoservice.com"
ADMIN_PW = "Admin123!"


def _uniq_email(tag: str = "v2") -> str:
    # Backend lowercases — keep lowercase for round-trip equality.
    return f"test_{tag}_{uuid.uuid4().hex[:10]}@example.com"


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


# ───────────────────── /v2/register/start ─────────────────────

class TestRegisterStart:
    def test_start_happy_path_returns_devcode(self, s):
        email = _uniq_email("happy")
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Jane", "lastName": "Doe",
            "email": email, "password": "Aa1!aaaa", "role": "customer",
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"] == email
        assert d["verificationId"].startswith("vrf_")
        assert isinstance(d.get("expiresIn"), int) and d["expiresIn"] > 0
        assert d.get("maxAttempts") == 5
        assert "devCode" in d and len(d["devCode"]) == 6 and d["devCode"].isdigit()

    def test_start_weak_password_returns_400(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "X", "lastName": "Y",
            "email": _uniq_email("weakpw"), "password": "short",
        })
        assert r.status_code == 400, r.text

    def test_start_weak_password_exposes_structured_code(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "X", "lastName": "Y",
            "email": _uniq_email("weakpw2"), "password": "short",
        })
        body = r.json()
        # Frontend needs to know WHICH rule failed to drive live indicator.
        # Either top-level `code` or details should reveal "WEAK_PASSWORD" + failed list.
        assert body.get("code") == "WEAK_PASSWORD" or \
            (body.get("details") or {}).get("code") == "WEAK_PASSWORD", body

    def test_start_invalid_email_400(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "X", "lastName": "Y",
            "email": "not-an-email", "password": "Aa1!aaaa",
        })
        assert r.status_code == 400, r.text

    def test_start_missing_firstname_400(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "", "lastName": "Y",
            "email": _uniq_email("nofn"), "password": "Aa1!aaaa",
        })
        assert r.status_code == 400, r.text

    def test_start_existing_email_409(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Admin", "lastName": "Dup",
            "email": ADMIN_EMAIL, "password": "Aa1!aaaa",
        })
        assert r.status_code == 409, r.text


# ───────────────────── /v2/register/verify ────────────────────

class TestRegisterVerify:
    def _start(self, s, email=None):
        email = email or _uniq_email("verify")
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Jane", "lastName": "Doe",
            "email": email, "password": "Aa1!aaaa", "role": "customer",
        })
        assert r.status_code == 200, r.text
        d = r.json()
        return email, d["verificationId"], d["devCode"]

    def test_verify_correct_code_issues_jwt_and_creates_user(self, s):
        email, vid, code = self._start(s)
        r = s.post(f"{API}/auth/v2/register/verify",
                   json={"verificationId": vid, "code": code})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("emailVerified") is True
        assert isinstance(d.get("accessToken"), str) and len(d["accessToken"]) > 30
        assert d["user"]["email"] == email
        assert d["user"]["role"] == "customer"
        assert d["user"].get("id")
        assert d.get("activeAccount")

        # JWT works with legacy /api/auth/me — proves it's the canonical envelope.
        me = s.get(f"{API}/auth/me",
                   headers={"Authorization": f"Bearer {d['accessToken']}"})
        assert me.status_code == 200, me.text
        me_body = me.json()
        assert me_body["user"]["email"] == email
        assert me_body.get("activeAccount") is not None

    def test_verify_wrong_code_returns_400(self, s):
        _e, vid, code = self._start(s)
        wrong = "000000" if code != "000000" else "111111"
        r = s.post(f"{API}/auth/v2/register/verify",
                   json={"verificationId": vid, "code": wrong})
        assert r.status_code == 400, r.text

    def test_verify_wrong_code_exposes_remaining_attempts(self, s):
        _e, vid, code = self._start(s)
        wrong = "000000" if code != "000000" else "111111"
        r = s.post(f"{API}/auth/v2/register/verify",
                   json={"verificationId": vid, "code": wrong})
        body = r.json()
        details = body.get("details") or {}
        assert body.get("code") == "INVALID_CODE" or details.get("code") == "INVALID_CODE"
        assert "remainingAttempts" in details or "remainingAttempts" in body

    def test_verify_lockout_after_5_attempts_returns_429(self, s):
        _e, vid, code = self._start(s)
        wrong = "111111" if code != "111111" else "222222"
        for _ in range(5):
            s.post(f"{API}/auth/v2/register/verify",
                   json={"verificationId": vid, "code": wrong})
        r6 = s.post(f"{API}/auth/v2/register/verify",
                    json={"verificationId": vid, "code": wrong})
        assert r6.status_code == 429, r6.text

    def test_verify_missing_fields_400(self, s):
        r = s.post(f"{API}/auth/v2/register/verify", json={})
        assert r.status_code == 400

    def test_verify_unknown_verification_id_404(self, s):
        r = s.post(f"{API}/auth/v2/register/verify",
                   json={"verificationId": "vrf_doesnotexist00", "code": "123456"})
        assert r.status_code == 404


# ───────────────────── /v2/register/resend ────────────────────

class TestRegisterResend:
    def test_resend_immediately_returns_429(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Jane", "lastName": "Doe",
            "email": _uniq_email("resend"), "password": "Aa1!aaaa",
        })
        assert r.status_code == 200
        vid = r.json()["verificationId"]
        r2 = s.post(f"{API}/auth/v2/register/resend",
                    json={"verificationId": vid})
        assert r2.status_code == 429, r2.text

    def test_resend_exposes_retryInSeconds(self, s):
        r = s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Jane", "lastName": "Doe",
            "email": _uniq_email("resend2"), "password": "Aa1!aaaa",
        })
        vid = r.json()["verificationId"]
        r2 = s.post(f"{API}/auth/v2/register/resend",
                    json={"verificationId": vid})
        body = r2.json()
        details = body.get("details") or {}
        assert "retryInSeconds" in body or "retryInSeconds" in details

    def test_resend_missing_id_400(self, s):
        r = s.post(f"{API}/auth/v2/register/resend", json={})
        assert r.status_code == 400


# ───────────────────── Legacy regression ──────────────────────

class TestLegacyAuthRegression:
    def test_legacy_login_admin_still_works(self, s):
        r = s.post(f"{API}/auth/login",
                   json={"email": ADMIN_EMAIL, "password": ADMIN_PW})
        assert r.status_code == 200, r.text
        d = r.json()
        assert "accessToken" in d
        assert d["user"]["email"] == ADMIN_EMAIL
        assert d["user"]["role"] == "admin"

        me = s.get(f"{API}/auth/me",
                   headers={"Authorization": f"Bearer {d['accessToken']}"})
        assert me.status_code == 200, me.text

    def test_legacy_register_still_works(self, s):
        email = _uniq_email("legacyreg")
        r = s.post(f"{API}/auth/register", json={
            "email": email, "password": "Aa1!aaaa",
            "firstName": "Leg", "lastName": "Acy", "role": "customer",
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert "accessToken" in d
        assert d["user"]["email"] == email


# ───────────────────── TTL index ──────────────────────────────

class TestEmailVerificationsIndex:
    def test_ttl_index_exists_on_expiresAt(self, s):
        """Ensure /start creates the TTL index. Connect directly to Mongo to inspect."""
        # Warm the endpoint so _ensure_indexes runs at least once.
        s.post(f"{API}/auth/v2/register/start", json={
            "firstName": "Idx", "lastName": "Check",
            "email": _uniq_email("idx"), "password": "Aa1!aaaa",
        })

        # Read MONGO_URL + DB_NAME from backend env and inspect with PyMongo (sync).
        from dotenv import dotenv_values
        env = dotenv_values("/app/backend/.env")
        mongo_url = env.get("MONGO_URL") or os.environ.get("MONGO_URL")
        db_name = env.get("DB_NAME") or os.environ.get("DB_NAME")
        assert mongo_url and db_name, "MONGO_URL/DB_NAME not configured"

        from pymongo import MongoClient
        client = MongoClient(mongo_url, serverSelectionTimeoutMS=5000)
        try:
            idx = client[db_name].email_verifications.index_information()
        finally:
            client.close()

        ttl_found = False
        for name, info in idx.items():
            keys = info.get("key", [])
            if any(k[0] == "expiresAt" for k in keys) and info.get("expireAfterSeconds") == 0:
                ttl_found = True
                break
        assert ttl_found, f"TTL index on expiresAt not found. indexes={list(idx.keys())}"


# ───────────────────── Google OAuth ───────────────────────────

class TestGoogleSession:
    def test_google_bogus_token_returns_401(self, s):
        r = s.post(f"{API}/auth/google/session",
                   json={"sessionToken": "obviously-not-a-real-token-xyz"})
        assert r.status_code == 401, r.text

    def test_google_missing_token_returns_400(self, s):
        r = s.post(f"{API}/auth/google/session", json={})
        assert r.status_code == 400, r.text
