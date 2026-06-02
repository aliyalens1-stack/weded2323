"""app.system.auth_password_reset — Forgot-password V2 (6-digit code flow).

Mounted on /api/auth/v2/password-reset/* — coexists with legacy
/api/auth/forgot-password + /api/auth/reset-password (token in URL).

    POST /api/auth/v2/password-reset/start    — email → 6-digit code emailed
    POST /api/auth/v2/password-reset/verify   — code → short-lived reset token
    POST /api/auth/v2/password-reset/confirm  — reset token + new password
    POST /api/auth/v2/password-reset/resend   — re-send code (60s cooldown)

Storage: `password_resets` collection (separate from email_verifications so the
two flows can have independent rate-limit / TTL settings). Codes are bcrypt-
hashed, never plaintext. Single source of truth for email delivery is
`app.system.email_delivery`.

Security
========
- Always returns 200/202 on `start`, even if email is unknown, to avoid
  user enumeration. Code is only stored+sent when user actually exists.
- Reset token issued by `verify` is a random 64-byte URL-safe string, stored
  hashed, expires 10 minutes after issue, single-use.
- New password validated by the same 5 rules as register (length, lower,
  upper, digit, special).
"""
from __future__ import annotations

import logging
import re
import secrets
from datetime import timedelta
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request

from app.core.db import get_db
from app.core.security import hash_pw, verify_pw
from app.core.utils import now_utc, uid
from app.system import email_delivery
from app.system.auth_v2 import (
    PW_RULES,
    _generate_code,
    _http_error,
    _validate_email,
    _validate_password,
    CODE_TTL_SECONDS,
    MAX_VERIFY_ATTEMPTS,
    RESEND_COOLDOWN_SECONDS,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth")

RESET_TOKEN_TTL_SECONDS = 10 * 60  # 10 minutes between verify→confirm


async def _ensure_indexes() -> None:
    db = get_db()
    try:
        await db.password_resets.create_index(
            "expiresAt", expireAfterSeconds=0, name="ttl_expiresAt"
        )
        await db.password_resets.create_index(
            "resetId", unique=True, name="uniq_resetId"
        )
        await db.password_resets.create_index("email", name="email_lookup")
    except Exception as exc:  # pragma: no cover
        logger.warning("auth_password_reset: ensure_indexes failed: %s", exc)


# ───────────────────────── /v2/password-reset/start ────────────────────
@router.post("/v2/password-reset/start")
async def reset_start(request: Request):
    """Generate a 6-digit code, store it, email it.

    Always returns 200 with the same shape regardless of whether the email
    exists (avoid enumeration). Code is only persisted when user is real.
    """
    await _ensure_indexes()
    db = get_db()
    body = await request.json()
    email = (body.get("email") or "").strip().lower()
    if not _validate_email(email):
        raise _http_error(400, "INVALID_EMAIL", "Invalid email address")

    user = await db.users.find_one({"email": email})
    reset_id = "rst_" + uid().replace("-", "")[:18]
    payload = {
        "resetId": reset_id,
        "email": email,
        "expiresIn": CODE_TTL_SECONDS,
        "maxAttempts": MAX_VERIFY_ATTEMPTS,
    }

    if not user:
        # Don't reveal anything — return a fake resetId.
        # No row is inserted; subsequent verify will return INVALID_CODE.
        return payload

    code = _generate_code()
    now = now_utc()
    expires_at = now + timedelta(seconds=CODE_TTL_SECONDS)
    await db.password_resets.insert_one({
        "resetId": reset_id,
        "userId": str(user["_id"]),
        "email": email,
        "codeHash": hash_pw(code),
        "attempts": 0,
        "resendCount": 0,
        "lastSentAt": now,
        "expiresAt": expires_at,
        "createdAt": now,
        "verifiedAt": None,
        "resetTokenHash": None,
        "resetTokenExpiresAt": None,
        "consumedAt": None,
    })

    # Attribution: record which delivery provider handled the code so the
    # admin dashboard can correlate password-reset funnel completion with
    # provider health (same pattern as email_verifications).
    _delivery = await email_delivery.send_password_reset_email(email, code)
    await db.password_resets.update_one(
        {"resetId": reset_id},
        {"$set": {
            "lastDeliveryProvider": _delivery.get("provider"),
            "lastDeliveryOk": bool(_delivery.get("ok")),
            "lastDeliveryFallback": bool(_delivery.get("fallback")),
            "lastDeliveryAt": now,
        }},
    )

    if await email_delivery.is_dev_mode():
        payload["devCode"] = code
    return payload


# ─────────────────────── /v2/password-reset/verify ────────────────────
@router.post("/v2/password-reset/verify")
async def reset_verify(request: Request):
    """Verify the 6-digit code → issue a short-lived reset token."""
    db = get_db()
    body = await request.json()
    reset_id = (body.get("resetId") or "").strip()
    code = (body.get("code") or "").strip()
    if not reset_id or not code:
        raise _http_error(400, "MISSING_FIELD", "resetId and code are required")

    row = await db.password_resets.find_one({"resetId": reset_id})
    if not row:
        # Either fake resetId from non-existent email, or row already
        # consumed/expired. Same generic error message.
        raise _http_error(400, "INVALID_CODE", "Verification code is incorrect")

    if row.get("consumedAt"):
        raise _http_error(409, "ALREADY_USED", "Reset already completed")

    expires_at = row.get("expiresAt")
    if expires_at is not None:
        if expires_at.tzinfo is None:
            from datetime import timezone
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if now_utc() > expires_at:
            raise _http_error(410, "EXPIRED", "Code has expired")

    attempts = int(row.get("attempts", 0))
    if attempts >= MAX_VERIFY_ATTEMPTS:
        raise _http_error(429, "TOO_MANY_ATTEMPTS", "Too many wrong attempts; request a new code")

    if not verify_pw(code, row.get("codeHash", "")):
        await db.password_resets.update_one(
            {"resetId": reset_id},
            {"$inc": {"attempts": 1}},
        )
        remaining = MAX_VERIFY_ATTEMPTS - attempts - 1
        raise _http_error(
            400, "INVALID_CODE", "Verification code is incorrect",
            remainingAttempts=max(0, remaining),
        )

    # Issue short-lived reset token.
    reset_token = secrets.token_urlsafe(48)
    expires = now_utc() + timedelta(seconds=RESET_TOKEN_TTL_SECONDS)
    await db.password_resets.update_one(
        {"resetId": reset_id},
        {"$set": {
            "verifiedAt": now_utc(),
            "resetTokenHash": hash_pw(reset_token),
            "resetTokenExpiresAt": expires,
        }},
    )
    return {
        "resetToken": reset_token,
        "resetId": reset_id,
        "expiresIn": RESET_TOKEN_TTL_SECONDS,
    }


# ────────────────────── /v2/password-reset/confirm ────────────────────
@router.post("/v2/password-reset/confirm")
async def reset_confirm(request: Request):
    """Apply the new password using the short-lived reset token."""
    db = get_db()
    body = await request.json()
    reset_id = (body.get("resetId") or "").strip()
    reset_token = (body.get("resetToken") or "").strip()
    new_password = body.get("password") or ""

    if not reset_id or not reset_token:
        raise _http_error(400, "MISSING_FIELD", "resetId and resetToken are required")

    failed = _validate_password(new_password)
    if failed:
        raise _http_error(400, "WEAK_PASSWORD", "Password does not meet requirements", failed=failed)

    row = await db.password_resets.find_one({"resetId": reset_id})
    if not row:
        raise _http_error(404, "NOT_FOUND", "Reset session not found")
    if row.get("consumedAt"):
        raise _http_error(409, "ALREADY_USED", "Reset already completed")
    if not row.get("verifiedAt") or not row.get("resetTokenHash"):
        raise _http_error(400, "NOT_VERIFIED", "Code must be verified first")

    expires = row.get("resetTokenExpiresAt")
    if expires is not None:
        if expires.tzinfo is None:
            from datetime import timezone
            expires = expires.replace(tzinfo=timezone.utc)
        if now_utc() > expires:
            raise _http_error(410, "EXPIRED", "Reset token expired; restart the flow")

    if not verify_pw(reset_token, row.get("resetTokenHash", "")):
        raise _http_error(401, "INVALID_TOKEN", "Reset token is invalid")

    user_id = row.get("userId")
    if not user_id:
        raise _http_error(500, "INTERNAL", "Missing userId in reset record")

    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"passwordHash": hash_pw(new_password), "passwordResetAt": now_utc().isoformat()}},
    )
    await db.password_resets.update_one(
        {"resetId": reset_id},
        {"$set": {"consumedAt": now_utc()}},
    )
    return {"ok": True, "passwordReset": True}


# ─────────────────────── /v2/password-reset/resend ────────────────────
@router.post("/v2/password-reset/resend")
async def reset_resend(request: Request):
    db = get_db()
    body = await request.json()
    reset_id = (body.get("resetId") or "").strip()
    if not reset_id:
        raise _http_error(400, "MISSING_FIELD", "resetId is required")

    row = await db.password_resets.find_one({"resetId": reset_id})
    if not row:
        # Same generic behaviour as start: don't reveal anything.
        return {"resetId": reset_id, "expiresIn": CODE_TTL_SECONDS}

    if row.get("consumedAt"):
        raise _http_error(409, "ALREADY_USED", "Reset already completed")

    last_sent = row.get("lastSentAt")
    if last_sent is not None:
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
    await db.password_resets.update_one(
        {"resetId": reset_id},
        {"$set": {
            "codeHash": hash_pw(new_code),
            "attempts": 0,
            "lastSentAt": now,
            "expiresAt": now + timedelta(seconds=CODE_TTL_SECONDS),
            "verifiedAt": None,
            "resetTokenHash": None,
            "resetTokenExpiresAt": None,
        }, "$inc": {"resendCount": 1}},
    )
    _delivery = await email_delivery.send_password_reset_email(row["email"], new_code)
    await db.password_resets.update_one(
        {"resetId": reset_id},
        {"$set": {
            "lastDeliveryProvider": _delivery.get("provider"),
            "lastDeliveryOk": bool(_delivery.get("ok")),
            "lastDeliveryFallback": bool(_delivery.get("fallback")),
            "lastDeliveryAt": now,
        }},
    )

    payload = {
        "resetId": reset_id,
        "expiresIn": CODE_TTL_SECONDS,
        "resendCount": int(row.get("resendCount", 0)) + 1,
    }
    if await email_delivery.is_dev_mode():
        payload["devCode"] = new_code
    return payload
