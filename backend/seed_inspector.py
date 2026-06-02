"""
seed_inspector.py — rebuild-safe inspector seed (Phase 2 hardening).

Creates ONE deterministic inspector and EAGERLY materializes every downstream
row the inspector workspace + analytics surfaces depend on. After a fresh
rebuild + this seed, the inspector can:

  • Login with email/password and immediately have a valid account row +
    capabilities — no lazy ensure on first login.
  • Land in the inspector cabinet without onboarding redirects (city,
    verifications, availability, skills, location all set).
  • Show up in matching / topology / exposures queries with a stable id.
  • Feed journey-analytics surfaces with attribution-stable rows so the
    metrics never reset to zero between rebuilds.

Idempotent: every collection write uses upsert by deterministic key, so the
script is safe to run repeatedly. Production rows owned by other users are
not touched — only documents bound to INSPECTOR_SEED_EMAIL.

Run:
    /root/.venv/bin/python /app/backend/seed_inspector.py

Env overrides:
    INSPECTOR_SEED_EMAIL     default: inspector@autoservice.com
    INSPECTOR_SEED_PASSWORD  default: Inspector123!
    INSPECTOR_SEED_CITY      default: Berlin
    MONGO_URL, DB_NAME       inherited from .env
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone

import bcrypt
from bson import ObjectId
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '.env'))

INSPECTOR_EMAIL    = os.environ.get('INSPECTOR_SEED_EMAIL', 'inspector@autoservice.com')
INSPECTOR_PASSWORD = os.environ.get('INSPECTOR_SEED_PASSWORD', 'Inspector123!')
INSPECTOR_CITY     = os.environ.get('INSPECTOR_SEED_CITY', 'Berlin')
INSPECTOR_FIRST    = 'Klaus'
INSPECTOR_LAST     = 'Müller'

# Berlin Mitte — stable coordinates for matching/topology.
CITY_COORDS = {
    'Berlin':    {'lat': 52.5200, 'lng': 13.4050, 'code': 'berlin',    'timezone': 'Europe/Berlin', 'country': 'DE', 'currency': 'EUR'},
    'Hamburg':   {'lat': 53.5511, 'lng':  9.9937, 'code': 'hamburg',   'timezone': 'Europe/Berlin', 'country': 'DE', 'currency': 'EUR'},
    'Munich':    {'lat': 48.1351, 'lng': 11.5820, 'code': 'munich',    'timezone': 'Europe/Berlin', 'country': 'DE', 'currency': 'EUR'},
    'Frankfurt': {'lat': 50.1109, 'lng':  8.6821, 'code': 'frankfurt', 'timezone': 'Europe/Berlin', 'country': 'DE', 'currency': 'EUR'},
}
CITY = CITY_COORDS.get(INSPECTOR_CITY, CITY_COORDS['Berlin'])

MONGO_URL = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
DB_NAME   = os.environ.get('DB_NAME', 'test_database')

SEED_TAG = 'phase2-inspector-rebuild-safe'


def hash_pw(plain: str) -> str:
    return bcrypt.hashpw(plain.encode(), bcrypt.gensalt()).decode()


def _upsert_user(db, now: datetime) -> dict:
    """Step 1 — idempotent users row."""
    payload = {
        'email': INSPECTOR_EMAIL,
        'passwordHash': hash_pw(INSPECTOR_PASSWORD),
        'firstName': INSPECTOR_FIRST,
        'lastName': INSPECTOR_LAST,
        'role': 'inspector',
        'isActive': True,
        'isVerified': True,                # email verified — skips Auth V2 verify gate
        'city': INSPECTOR_CITY,            # city onboarding satisfied
        'cityCode': CITY['code'],
        'phone': '+49 30 12345678',
        'seedTag': SEED_TAG,
    }
    existing = db.users.find_one({'email': INSPECTOR_EMAIL})
    if existing:
        db.users.update_one({'_id': existing['_id']}, {'$set': payload})
        user = db.users.find_one({'_id': existing['_id']})
    else:
        payload['createdAt'] = now
        result = db.users.insert_one(payload)
        user = db.users.find_one({'_id': result.inserted_id})
    return user


def _upsert_account(db, user_id: str, display_name: str, now: datetime) -> str:
    """Step 2 — eager-create accounts row (kind=inspector). Mirrors
    ensure_account_for_user() so the inspector never hits the lazy path."""
    result = db.accounts.update_one(
        {'userId': user_id, 'kind': 'inspector'},
        {
            '$setOnInsert': {
                'userId': user_id,
                'kind': 'inspector',
                'status': 'active',
                'displayName': display_name,
                'avatar': None,
                'legacyRole': 'inspector',
                'isPrimary': True,
                'stats': {
                    'rating': 4.8,
                    'reviewsCount': 0,
                    'completedJobs': 0,
                    'cancelledJobs': 0,
                    'earningsTotalCents': 0,
                },
                'createdAt': now,
                'seedTag': SEED_TAG,
            },
            '$set': {'updatedAt': now},
        },
        upsert=True,
    )
    if result.upserted_id is not None:
        return str(result.upserted_id)
    existing = db.accounts.find_one({'userId': user_id, 'kind': 'inspector'}, {'_id': 1})
    return str(existing['_id'])


def _upsert_capabilities(db, account_id: str, now: datetime) -> None:
    """Step 3 — account_capabilities (inspect, verified)."""
    db.account_capabilities.update_one(
        {'accountId': account_id, 'capability': 'inspect'},
        {
            '$setOnInsert': {
                'accountId': account_id,
                'capability': 'inspect',
                'status': 'verified',
                'specializations': ['vehicle_inspection', 'pre_purchase'],
                'verifiedAt': now,
                'verifiedBy': 'system:seed_inspector',
                'createdAt': now,
                'seedTag': SEED_TAG,
            },
            '$set': {'updatedAt': now},
        },
        upsert=True,
    )


def _upsert_verifications(db, user_id: str, now: datetime) -> None:
    """Step 4 — inspector_verifications: identity + professional verified.

    Without these the inspector cabinet shows the "Pending verification"
    banner and matching blocks them out of jobs.
    """
    docs = [
        {
            '_id': f'ver_{user_id}_identity',
            'userId': user_id,
            'kind': 'identity',
            'status': 'verified',
            'fileBase64': '',
            'reviewedBy': 'system:seed_inspector',
            'reviewedAt': now,
            'note': 'Auto-verified by seed_inspector.py',
            'createdAt': now,
            'seedTag': SEED_TAG,
        },
        {
            '_id': f'ver_{user_id}_professional',
            'userId': user_id,
            'kind': 'professional',
            'status': 'verified',
            'fileBase64': '',
            'reviewedBy': 'system:seed_inspector',
            'reviewedAt': now,
            'note': 'TÜV-equivalent certification on file',
            'createdAt': now,
            'seedTag': SEED_TAG,
        },
    ]
    for d in docs:
        db.inspector_verifications.update_one(
            {'_id': d['_id']},
            {'$set': d},
            upsert=True,
        )


def _upsert_provider_profile(db, user_id: str, account_id: str, now: datetime) -> None:
    """Step 5 — provider_skills + provider_availability + provider_locations
    + provider_performance baseline. Bound to BOTH user_id and account_id so
    every downstream matching path resolves to this inspector.
    """
    skill_id = f'skill_{user_id}_inspect'
    db.provider_skills.update_one(
        {'_id': skill_id},
        {
            '$set': {
                '_id': skill_id,
                'userId': user_id,
                'accountId': account_id,
                'service': 'vehicle_inspection',
                'level': 'expert',
                'yearsExperience': 8,
                'certifications': ['TÜV-DEKRA', 'A|SEARCH Certified'],
                'spokenLanguages': ['de', 'en', 'ru'],
                'updatedAt': now,
                'seedTag': SEED_TAG,
            }
        },
        upsert=True,
    )

    db.provider_availability.update_one(
        {'userId': user_id},
        {
            '$set': {
                'userId': user_id,
                'accountId': account_id,
                'providerSlug': f'inspector-{user_id[:8]}',
                'status': 'available',
                'weeklyHours': {
                    'mon': [{'from': '09:00', 'to': '18:00'}],
                    'tue': [{'from': '09:00', 'to': '18:00'}],
                    'wed': [{'from': '09:00', 'to': '18:00'}],
                    'thu': [{'from': '09:00', 'to': '18:00'}],
                    'fri': [{'from': '09:00', 'to': '16:00'}],
                    'sat': [],
                    'sun': [],
                },
                'updatedAt': now,
                'seedTag': SEED_TAG,
            }
        },
        upsert=True,
    )

    db.provider_locations.update_one(
        {'userId': user_id},
        {
            '$set': {
                'userId': user_id,
                'accountId': account_id,
                'city': INSPECTOR_CITY,
                'cityCode': CITY['code'],
                'country': CITY['country'],
                'lat': CITY['lat'],
                'lng': CITY['lng'],
                'radiusKm': 25,
                'updatedAt': now,
                'seedTag': SEED_TAG,
            }
        },
        upsert=True,
    )

    db.provider_performance.update_one(
        {'userId': user_id},
        {
            '$set': {
                'userId': user_id,
                'accountId': account_id,
                'jobsCompleted': 0,
                'jobsCancelled': 0,
                'avgResponseSec': None,
                'avgRating': 4.8,
                'lastJobAt': None,
                'updatedAt': now,
                'seedTag': SEED_TAG,
            }
        },
        upsert=True,
    )


def main() -> int:
    client = MongoClient(MONGO_URL)
    db = client.get_database(DB_NAME)
    now = datetime.now(timezone.utc)

    # 1. user
    user = _upsert_user(db, now)
    user_id = str(user['_id'])
    display = f'{INSPECTOR_FIRST} {INSPECTOR_LAST}'

    # 2. account
    account_id = _upsert_account(db, user_id, display, now)

    # 3. capabilities
    _upsert_capabilities(db, account_id, now)

    # 4. verifications
    _upsert_verifications(db, user_id, now)

    # 5. provider profile (skills + availability + location + performance)
    _upsert_provider_profile(db, user_id, account_id, now)

    # Summary
    print(f'[seed_inspector] ✅ rebuild-safe seed complete')
    print(f'[seed_inspector]   userId       = {user_id}')
    print(f'[seed_inspector]   accountId    = {account_id}')
    print(f'[seed_inspector]   email        = {INSPECTOR_EMAIL}')
    print(f'[seed_inspector]   password     = {INSPECTOR_PASSWORD}')
    print(f'[seed_inspector]   city         = {INSPECTOR_CITY} ({CITY["lat"]}, {CITY["lng"]})')
    print(f'[seed_inspector]   account.kind = inspector, capabilities = [inspect], verifications = [identity, professional]')

    # Stable handle for downstream seeds (seed_inspector_jobs.py keys off email).
    return 0


if __name__ == '__main__':
    sys.exit(main())
