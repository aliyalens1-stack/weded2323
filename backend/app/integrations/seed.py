"""app.integrations.seed — initial credentials seed (idempotent).

On first boot, seeds Stripe test keys (provided by the user) so that
the integration is immediately usable. Subsequent boots: NO-OP (idempotent
guard checks if the provider already has a record).
"""
from __future__ import annotations

import logging

from . import credentials_service

logger = logging.getLogger(__name__)


# User-provided Stripe TEST keys (rotateable from admin UI).
_STRIPE_TEST_DEFAULTS = {
    # Real Stripe TEST keys removed from version control.
    # Admin must paste them into the integration credentials UI on first boot
    # (or set them via /api/admin/integrations/stripe).
    "publishable_key": "",
    "secret_key": "",
    "restricted_key": "",
    "webhook_secret": "",
}


async def seed_defaults(*, db) -> None:
    """Idempotently seed default credentials. Logs once at startup."""
    existing = await db["integration_credentials"].find_one({"_id": "stripe"}, {"_id": 1})
    if existing:
        logger.info("integrations.seed: stripe already configured — skipping seed")
        return
    await credentials_service.upsert(
        "stripe",
        _STRIPE_TEST_DEFAULTS,
        mode="test",
        enabled=True,
        actor="seed",
        db=db,
    )
    logger.info("integrations.seed: stripe TEST keys seeded (admin can rotate via /api/admin/integrations)")
