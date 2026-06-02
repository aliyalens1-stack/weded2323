"""app.system.auth_v2 — Auth V2: guided onboarding identity flow.

Adds, alongside the legacy `/api/auth/register`:

    POST /api/auth/v2/register/start    — name+email+password → 6-digit code (email verify)
    POST /api/auth/v2/register/verify   — code → user created, JWT issued
    POST /api/auth/v2/register/resend   — re-send code (60s cooldown)
    POST /api/auth/google/session       — Emergent Google Auth → JWT
    GET  /api/auth/config               — public-safe flags (Google/Apple enabled)

Auth V2.1 integration layer:
Email delivery and provider toggles live in `auth_settings` + `resend`
records in `integration_credentials` (managed via admin UI). Switching
mock→Resend→SendGrid requires zero code changes — just admin Save+Test.

Single-source-of-truth: re-uses `_user_public_view`, `ensure_account_for_user`,
`issue_account_jwt`, and the same `users` collection that the legacy register
writes to. JWTs are identical to legacy login. Old clients keep working.
"""
from __future__ import annotations

import logging
import re
import secrets
import string
from datetime import timedelta
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request

from app.core.db import get_db
from app.core.security import hash_pw, verify_pw
from app.core.utils import now_utc, uid
from app.core.identity_runtime import (
    ensure_account_for_user,
    get_user_accounts,
    issue_account_jwt,
)
from app.system.auth import _user_public_view  # reuse the canonical shape
from app.system import email_delivery

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth")

# ───────────────────────── Configuration ─────────────────────────
CODE_TTL_SECONDS = 15 * 60            # 15 min until code expires
MAX_VERIFY_ATTEMPTS = 5               # wrong tries before lockout
RESEND_COOLDOWN_SECONDS = 60          # min seconds between resends
EMERGENT_OAUTH_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"

# Password complexity — kept in sync with frontend live indicator.
PW_RULES = [
    ("length", lambda p: len(p) >= 8),
    ("lower",  lambda p: bool(re.search(r"[a-z]", p))),
    ("upper",  lambda p: bool(re.search(r"[A-Z]", p))),
    ("digit",  lambda p: bool(re.search(r"\d", p))),
    ("special", lambda p: bool(re.search(r"[^A-Za-z0-9]", p))),
]


def _validate_password(pw: str) -> list[str]:
    """Return the list of rule names that FAILED. Empty list = OK."""
    return [name for name, check in PW_RULES if not check(pw)]


def _validate_email(email: str) -> bool:
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email))


def _http_error(status: int, code: str, message: str, **details) -> HTTPException:
    """Raise a structured error that the global exception handler will pass through.

    The handler in server.py recognizes `{"error": True, ...}` and forwards as-is;
    anything else collapses to a generic envelope and loses `details`.
    """
    return HTTPException(status, {
        "error": True,
        "code": code,
        "message": message,
        "details": details or {},
    })


def _generate_code() -> str:
    """Cryptographically random 6-digit code."""
    return "".join(secrets.choice(string.digits) for _ in range(6))


async def _ensure_indexes() -> None:
    """TTL on expiresAt + unique-ish indexes. Idempotent."""
    db = get_db()
    try:
        await db.email_verifications.create_index(
            "expiresAt", expireAfterSeconds=0, name="ttl_expiresAt"
        )
        await db.email_verifications.create_index(
            "verificationId", unique=True, name="uniq_verificationId"
        )
        await db.email_verifications.create_index(
            "email", name="email_lookup"
        )
    except Exception as exc:  # pragma: no cover — log only
        logger.warning("auth_v2: ensure_indexes failed: %s", exc)


async def _maybe_dev_code(code: str) -> Optional[str]:
    """Return the code itself if auth_settings.authDevMode is on, else None.

    The previous AUTH_V2_DEV_MODE env flag has been moved into the
    DB-stored auth_settings record so admins can flip it without redeploy.
    """
    try:
        return code if await email_delivery.is_dev_mode() else None
    except Exception as exc:  # noqa: BLE001
        logger.warning("auth_v2: dev-mode read failed (assuming OFF): %s", exc)
        return None


# ──────────────────────── /v2/register/start ────────────────────
@router.post("/v2/register/start")
async def register_start(request: Request):
    """Validate input, create email_verifications row, return verificationId.

    Body: { firstName, lastName, email, password, role?, referralCode? }
    """
    await _ensure_indexes()
    db = get_db()
    body = await request.json()

    first_name = (body.get("firstName") or "").strip()
    last_name = (body.get("lastName") or "").strip()
    email = (body.get("email") or "").strip().lower()
    password = body.get("password") or ""
    role_raw = (body.get("role") or "customer").strip()
    referral = (body.get("referralCode") or body.get("refCode") or "").strip().upper() or None

    if not first_name:
        raise _http_error(400, "MISSING_FIELD", "firstName is required", field="firstName")
    if not _validate_email(email):
        raise _http_error(400, "INVALID_EMAIL", "Invalid email address")

    failed = _validate_password(password)
    if failed:
        raise _http_error(400, "WEAK_PASSWORD", "Password does not meet requirements", failed=failed)

    role = role_raw if role_raw in ("customer", "provider_owner", "inspector", "provider") else "customer"

    if await db.users.find_one({"email": email}):
        raise _http_error(409, "EMAIL_TAKEN", "User with this email already exists")

    code = _generate_code()
    verification_id = "vrf_" + uid().replace("-", "")[:18]
    now = now_utc()
    expires_at = now + timedelta(seconds=CODE_TTL_SECONDS)

    await db.email_verifications.insert_one({
        "verificationId": verification_id,
        "email": email,
        "codeHash": hash_pw(code),
        "firstName": first_name,
        "lastName": last_name,
        "passwordHash": hash_pw(password),
        "role": role,
        "referralCode": referral,
        "attempts": 0,
        "resendCount": 0,
        "lastSentAt": now,
        "expiresAt": expires_at,
        "createdAt": now,
        "verifiedAt": None,
    })

    # Send + capture delivery provider for auth-funnel correlation.
    _delivery = await email_delivery.send_verification_email(email, code)
    await db.email_verifications.update_one(
        {"verificationId": verification_id},
        {"$set": {
            "lastDeliveryProvider": _delivery.get("provider") if _delivery else None,
            "lastDeliveryOk": bool(_delivery.get("ok")) if _delivery else False,
            "lastDeliveryFallback": bool(_delivery.get("fallback")) if _delivery else False,
            "lastDeliveryAt": now,
        }},
    )

    # Dev-mode: expose code so the preview UI / tester can complete the flow.
    payload = {
        "verificationId": verification_id,
        "email": email,
        "expiresIn": CODE_TTL_SECONDS,
        "maxAttempts": MAX_VERIFY_ATTEMPTS,
    }
    dev_code = await _maybe_dev_code(code)
    if dev_code:
        payload["devCode"] = dev_code  # only when admin has authDevMode=on
    return payload


# ─────────────────────── /v2/register/resend ────────────────────
@router.post("/v2/register/resend")
async def register_resend(request: Request):
    """Issue a fresh code for an existing verificationId. Cooldown 60s."""
    db = get_db()
    body = await request.json()
    verification_id = (body.get("verificationId") or "").strip()
    if not verification_id:
        raise _http_error(400, "MISSING_FIELD", "verificationId is required", field="verificationId")

    row = await db.email_verifications.find_one({"verificationId": verification_id})
    if not row:
        raise _http_error(404, "NOT_FOUND", "Verification not found or expired")
    if row.get("verifiedAt"):
        raise _http_error(409, "ALREADY_VERIFIED", "Email already verified")

    last_sent = row.get("lastSentAt")
    if last_sent is not None:
        # MongoDB may return naive datetimes; normalize.
        if last_sent.tzinfo is None:
            from datetime import timezone
            last_sent = last_sent.replace(tzinfo=timezone.utc)
        elapsed = (now_utc() - last_sent).total_seconds()
        if elapsed < RESEND_COOLDOWN_SECONDS:
            raise _http_error(
                429, "COOLDOWN", "Please wait before resending the code",
                retryInSeconds=int(RESEND_COOLDOWN_SECONDS - elapsed),
            )

    new_code = _generate_code()
    now = now_utc()
    await db.email_verifications.update_one(
        {"verificationId": verification_id},
        {"$set": {
            "codeHash": hash_pw(new_code),
            "attempts": 0,
            "lastSentAt": now,
            "expiresAt": now + timedelta(seconds=CODE_TTL_SECONDS),
        }, "$inc": {"resendCount": 1}},
    )
    _delivery = await email_delivery.send_verification_email(row["email"], new_code)
    await db.email_verifications.update_one(
        {"verificationId": verification_id},
        {"$set": {
            "lastDeliveryProvider": _delivery.get("provider"),
            "lastDeliveryOk": bool(_delivery.get("ok")),
            "lastDeliveryFallback": bool(_delivery.get("fallback")),
            "lastDeliveryAt": now,
        }},
    )

    payload = {
        "verificationId": verification_id,
        "expiresIn": CODE_TTL_SECONDS,
        "resendCount": int(row.get("resendCount", 0)) + 1,
    }
    dev_code = await _maybe_dev_code(new_code)
    if dev_code:
        payload["devCode"] = dev_code
    return payload


# ─────────────────────── /v2/register/verify ────────────────────
@router.post("/v2/register/verify")
async def register_verify(request: Request):
    """Verify the 6-digit code → create the user → return the JWT envelope."""
    db = get_db()
    body = await request.json()
    verification_id = (body.get("verificationId") or "").strip()
    code = (body.get("code") or "").strip()
    role_override = (body.get("role") or "").strip() or None

    if not verification_id or not code:
        raise _http_error(400, "MISSING_FIELD", "verificationId and code are required")

    row = await db.email_verifications.find_one({"verificationId": verification_id})
    if not row:
        raise _http_error(404, "NOT_FOUND", "Verification not found or expired")

    if row.get("verifiedAt"):
        raise _http_error(409, "ALREADY_VERIFIED", "Email already verified")

    # Normalize expiresAt for comparison.
    expires_at = row.get("expiresAt")
    if expires_at is not None:
        if expires_at.tzinfo is None:
            from datetime import timezone
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if now_utc() > expires_at:
            raise _http_error(410, "EXPIRED", "Verification code has expired")

    attempts = int(row.get("attempts", 0))
    if attempts >= MAX_VERIFY_ATTEMPTS:
        raise _http_error(429, "TOO_MANY_ATTEMPTS", "Too many wrong attempts; request a new code")

    if not verify_pw(code, row.get("codeHash", "")):
        await db.email_verifications.update_one(
            {"verificationId": verification_id},
            {"$inc": {"attempts": 1}},
        )
        remaining = MAX_VERIFY_ATTEMPTS - attempts - 1
        raise _http_error(
            400, "INVALID_CODE", "Verification code is incorrect",
            remainingAttempts=max(0, remaining),
        )

    # ── Code valid → create the user (mirror legacy /auth/register) ──
    email = row["email"]
    if await db.users.find_one({"email": email}):
        # Edge case: someone raced and registered already.
        await db.email_verifications.update_one(
            {"verificationId": verification_id},
            {"$set": {"verifiedAt": now_utc()}},
        )
        raise _http_error(409, "EMAIL_TAKEN", "User with this email already exists")

    role_in_row = row.get("role", "customer")
    role = role_override or role_in_row
    if role not in ("customer", "provider_owner", "inspector", "provider"):
        role = "customer"

    user_doc = {
        "email": email,
        "passwordHash": row["passwordHash"],
        "firstName": row.get("firstName", ""),
        "lastName": row.get("lastName", ""),
        "role": role,
        "isActive": True,
        "createdAt": now_utc().isoformat(),
        "emailVerifiedAt": now_utc().isoformat(),
    }
    result = await db.users.insert_one(user_doc)
    user_id = str(result.inserted_id)
    user_doc_with_id = {**user_doc, "_id": result.inserted_id}

    active = await ensure_account_for_user(user_doc_with_id)
    accounts = await get_user_accounts(user_id)

    # Referral code, mirroring legacy /auth/register behaviour.
    ref_result = None
    ref_code = row.get("referralCode")
    if ref_code:
        try:
            from app.referrals import apply_referral_code, ensure_referral_code
            ip = request.headers.get("x-forwarded-for") or (
                request.client.host if request.client else None
            )
            device = request.headers.get("x-device-id")
            owner_type = "provider" if role.startswith("provider") else "customer"
            ref_result = await apply_referral_code(
                code=ref_code,
                invited_user_id=user_id if owner_type == "customer" else None,
                invited_slug=None,
                ip=ip,
                device_id=device,
            )
            await ensure_referral_code(user_id, user_doc_with_id)
        except Exception as exc:
            ref_result = {"ok": False, "reason": f"error: {exc}"}

    access_token = issue_account_jwt(
        user_id=user_id,
        user_email=email,
        legacy_role=role,
        account=active,
    )

    await db.email_verifications.update_one(
        {"verificationId": verification_id},
        {"$set": {"verifiedAt": now_utc()}},
    )

    return {
        "accessToken": access_token,
        "user": _user_public_view(user_doc_with_id),
        "accounts": [a.to_json() for a in accounts],
        "activeAccount": active.to_json(),
        "referralApplied": ref_result,
        "emailVerified": True,
    }


# ─────────────────────────── Google Auth ────────────────────────
async def _resolve_emergent_session(session_token: str) -> dict:
    """Call Emergent's session-data endpoint to translate session token → profile."""
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            EMERGENT_OAUTH_URL,
            headers={"X-Session-ID": session_token},
        )
    if resp.status_code != 200:
        raise _http_error(401, "GOOGLE_INVALID_SESSION", f"Emergent session invalid (status {resp.status_code})")
    return resp.json()


@router.post("/google/session")
async def google_session(request: Request):
    """Accept Emergent `sessionToken` → upsert user → return our JWT envelope."""
    if not await email_delivery.is_google_enabled():
        raise _http_error(403, "GOOGLE_DISABLED", "Google authentication is disabled by admin")
    body = await request.json()
    session_token = (body.get("sessionToken") or body.get("session_token") or "").strip()
    requested_role = (body.get("role") or "").strip() or None

    if not session_token:
        raise _http_error(400, "MISSING_FIELD", "sessionToken is required", field="sessionToken")

    profile = await _resolve_emergent_session(session_token)
    email = (profile.get("email") or "").strip().lower()
    name = profile.get("name") or ""
    picture = profile.get("picture") or ""

    if not email:
        raise _http_error(400, "GOOGLE_NO_EMAIL", "Emergent did not return an email for this session")

    db = get_db()
    existing = await db.users.find_one({"email": email})

    if existing:
        user_doc_with_id = existing
        user_id = str(existing["_id"])
        # Idempotent: refresh google linkage + avatar.
        await db.users.update_one(
            {"_id": existing["_id"]},
            {"$set": {
                "googleLinked": True,
                "googlePicture": picture,
                "lastLoginAt": now_utc().isoformat(),
                "emailVerifiedAt": existing.get("emailVerifiedAt") or now_utc().isoformat(),
            }},
        )
    else:
        # New user via Google — split "First Last" if Google name is monolithic.
        parts = name.strip().split(" ", 1)
        first_name = parts[0] if parts else ""
        last_name = parts[1] if len(parts) > 1 else ""
        role = requested_role if requested_role in (
            "customer", "provider_owner", "inspector", "provider"
        ) else "customer"

        user_doc = {
            "email": email,
            "passwordHash": "",  # no local password — login via Google only
            "firstName": first_name,
            "lastName": last_name,
            "role": role,
            "isActive": True,
            "googleLinked": True,
            "googlePicture": picture,
            "createdAt": now_utc().isoformat(),
            "emailVerifiedAt": now_utc().isoformat(),
            "lastLoginAt": now_utc().isoformat(),
        }
        result = await db.users.insert_one(user_doc)
        user_doc_with_id = {**user_doc, "_id": result.inserted_id}
        user_id = str(result.inserted_id)

    active = await ensure_account_for_user(user_doc_with_id)
    accounts = await get_user_accounts(user_id)

    access_token = issue_account_jwt(
        user_id=user_id,
        user_email=email,
        legacy_role=user_doc_with_id.get("role", "customer"),
        account=active,
    )

    return {
        "accessToken": access_token,
        "user": _user_public_view(user_doc_with_id),
        "accounts": [a.to_json() for a in accounts],
        "activeAccount": active.to_json(),
        "isNewUser": not existing,
        "provider": "google",
    }



# ─────────────────────────────── Auth config ──────────────────────────
@router.get("/config")
async def auth_config():
    """Public-safe flags driving the auth UI: which social providers are on,
    whether dev-mode (devCode in responses) is on.

    Frontend uses this to hide / disable Google or Apple buttons when admin
    has toggled them off, without baking any flag into the bundle.
    """
    settings = await email_delivery.get_auth_settings()
    return {
        "googleAuthEnabled": email_delivery._truthy(settings.get("googleAuthEnabled")),
        "appleAuthEnabled": email_delivery._truthy(settings.get("appleAuthEnabled")),
        "authDevMode": email_delivery._truthy(settings.get("authDevMode")),
        "emailProvider": settings.get("emailProvider", "mock"),
    }
