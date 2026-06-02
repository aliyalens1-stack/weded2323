"""
Inspector Journey Analytics — Phase 1-S

Read-only aggregations over the existing `inspection_timeline_events` and
`inspection_reports_v2` collections. No new state vocabulary, no new
write paths — this module strictly projects what is already being logged
by the v2 inspection stack (UX-4B timeline + UX-4C evidence guards).

Surfaces:

  GET /api/inspector/journey/{job_id}
      Per-job journey breakdown for the owning inspector.
      • started_at, submitted_at, total_duration_sec
      • per_section_duration_sec (chronologically-attributed)
      • items_touched (status changes)
      • media_uploaded count + per-context breakdown
      • suspicion_summary (counts by code)
      • timeline (ordered list of event types + at, redacted for non-admins)

  GET /api/inspector/analytics/me
      Personal portfolio metrics for the calling inspector.
      • totals: jobs_completed, jobs_in_progress, reports_submitted,
        reports_approved, reports_rejected
      • avg_duration_sec per submitted report (last 30d)
      • avg_score_given (last 30d)
      • critical_rate, warning_rate (avg per report)
      • suspicion_codes top-5 (in case the inspector has unusual patterns)
      • activity_by_day: { "YYYY-MM-DD": count } — last 30 days

Authorization:
  • `/journey/{job_id}` — must own the job (`inspectorId == ctx.user_id`)
    OR be admin. Otherwise 403.
  • `/analytics/me`   — any authenticated inspector.

Designed to power both the mobile inspector app (post-submit "Your
journey" screen) and a future admin dashboard.
"""
from __future__ import annotations

import logging
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.core.db import get_db
from app.core.identity_runtime import IdentityContext, decode_and_resolve

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/inspector", tags=["inspector_analytics"])


# ── helpers ──────────────────────────────────────────────────────────────
def _parse_iso(s: Any) -> datetime | None:
    if not s:
        return None
    if isinstance(s, datetime):
        return s if s.tzinfo else s.replace(tzinfo=timezone.utc)
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except Exception:
        return None


def _seconds_between(a: datetime | None, b: datetime | None) -> float:
    if not a or not b:
        return 0.0
    return max(0.0, (b - a).total_seconds())


# ── /journey/{job_id} ────────────────────────────────────────────────────
@router.get("/journey/{job_id}")
async def journey(
    job_id: str,
    ctx: IdentityContext = Depends(decode_and_resolve),  # noqa: B008
):
    """Per-job inspector journey breakdown.

    Returns a single canonical projection of what happened during a single
    inspection — useful for the inspector's post-submit "Your journey"
    screen and for admin forensic review.
    """
    db = get_db()

    job = await db.inspection_jobs.find_one(
        {"_id": job_id}, {"_id": 0, "inspectorId": 1, "status": 1, "vehicle": 1, "brand": 1, "model": 1}
    )
    if not job:
        raise HTTPException(404, "job not found")

    is_owner = job.get("inspectorId") == ctx.user_id
    is_admin = ctx.account and getattr(ctx.account, "role", None) == "admin"
    if not (is_owner or is_admin):
        raise HTTPException(403, "not allowed")

    # All timeline events, oldest first.
    events: list[dict] = []
    async for ev in db.inspection_timeline_events.find(
        {"jobId": job_id}, {"_id": 0},
    ).sort("at", 1):
        events.append(ev)

    # Anchor timestamps
    started_at: datetime | None = None
    submitted_at: datetime | None = None
    item_changes: list[tuple[str, str, datetime]] = []  # (sectionId, itemId, at)
    media_events: list[dict] = []
    suspicion_codes: Counter = Counter()

    for ev in events:
        at = _parse_iso(ev.get("at"))
        et = ev.get("eventType", "")
        if et == "inspection.started" and started_at is None:
            started_at = at
        if et in ("report.submitted",) and at:
            submitted_at = at
        # Items: timeline emits `item.flagged_critical|warning` (when not OK).
        # For "ok" transitions we fall back to using report.updatedAt — but
        # for journey-attribution we use timeline events when present so
        # the data stays additive.
        payload = ev.get("payload") or {}
        if et.startswith("item.") and at and payload.get("sectionId") and payload.get("itemId"):
            item_changes.append((payload["sectionId"], payload["itemId"], at))
        if et.startswith("media.uploaded"):
            media_events.append({
                "at": ev.get("at"),
                "context": et.removeprefix("media.uploaded."),
                "sectionId": payload.get("sectionId"),
                "itemId": payload.get("itemId"),
            })
        for s in (ev.get("suspicion") or []):
            code = s.get("code")
            if code:
                suspicion_codes[code] += 1

    # If timeline lacks started/submitted (legacy), fall back to report doc.
    report = await db.inspection_reports_v2.find_one(
        {"jobId": job_id}, {"_id": 0, "createdAt": 1, "submittedAt": 1, "status": 1,
                            "overallScore": 1, "recommendation": 1, "sections": 1}
    )
    if not started_at and report and report.get("createdAt"):
        started_at = _parse_iso(report["createdAt"])
    if not submitted_at and report and report.get("submittedAt"):
        submitted_at = _parse_iso(report["submittedAt"])

    # Per-section duration: sum gaps between consecutive item-events within
    # the same section, plus the gap from the section's first event back to
    # the previous event (or `started_at`).
    per_section_sec: dict[str, float] = defaultdict(float)
    if item_changes:
        # Sort by time (already sorted because pulled in order, but make explicit)
        item_changes.sort(key=lambda x: x[2])
        # Walk: each event "claims" the time since the previous event for
        # its section. The very first event claims time since started_at.
        prev_at = started_at or item_changes[0][2]
        for sid, _iid, at in item_changes:
            per_section_sec[sid] += _seconds_between(prev_at, at)
            prev_at = at

    # Media stats
    media_count = len(media_events)
    media_by_context: dict[str, int] = defaultdict(int)
    for m in media_events:
        media_by_context[m["context"] or "general"] += 1

    # Score / recommendation breakdown — directly from the report doc.
    critical_count = warning_count = ok_count = pending_count = 0
    if report and report.get("sections"):
        for s in report["sections"]:
            for it in s.get("items", []):
                st = it.get("status") or "pending"
                if st == "critical": critical_count += 1
                elif st == "warning": warning_count += 1
                elif st == "ok": ok_count += 1
                else: pending_count += 1

    return {
        "jobId": job_id,
        "vehicle": {
            "brand": job.get("brand"),
            "model": job.get("model"),
        },
        "jobStatus": job.get("status"),
        "reportStatus": (report or {}).get("status"),
        "startedAt": started_at.isoformat() if started_at else None,
        "submittedAt": submitted_at.isoformat() if submitted_at else None,
        "totalDurationSec": _seconds_between(started_at, submitted_at),
        "perSectionSec": dict(per_section_sec),
        "itemChangesCount": len(item_changes),
        "mediaUploaded": media_count,
        "mediaByContext": dict(media_by_context),
        "suspicionSummary": dict(suspicion_codes),
        "score": {
            "overall": (report or {}).get("overallScore"),
            "recommendation": (report or {}).get("recommendation"),
            "criticalCount": critical_count,
            "warningCount": warning_count,
            "okCount": ok_count,
            "pendingCount": pending_count,
        },
        "timeline": [
            {"at": ev.get("at"), "type": ev.get("eventType"), "payload": ev.get("payload")}
            for ev in events
        ] if is_admin else None,  # full event-by-event only for admins
    }


# ── /analytics/me ────────────────────────────────────────────────────────
@router.get("/analytics/me")
async def my_analytics(
    ctx: IdentityContext = Depends(decode_and_resolve),  # noqa: B008
):
    """Portfolio metrics for the calling inspector — last 30 days."""
    if ctx.account is None or getattr(ctx.account, "kind", None) != "inspector":
        raise HTTPException(403, "inspector role required")

    db = get_db()
    since = datetime.now(timezone.utc) - timedelta(days=30)

    # ── Operator workflow funnel — last 30 days ───────────────────────
    # Source of truth for each step matches the existing write paths used
    # by the inspector workspace; no new vocabulary introduced.
    #   • requestsReceived → inspector_exposures (matching surfaced the job)
    #   • opened           → inspector_exposure_events (type=opened)
    #   • startedBids      → quotes (status=draft, providerUserId=ctx.user_id)
    #   • submittedBids    → quotes (status in submitted|sent|accepted, providerUserId=ctx.user_id)
    #   • completedJobs    → inspection_jobs (status=done, inspectorId=ctx.user_id)
    requests_received = await db.inspector_exposures.count_documents(
        {"inspectorId": ctx.user_id, "createdAt": {"$gte": since.isoformat()}}
    ) or await db.inspector_exposures.count_documents(
        {"userId": ctx.user_id, "createdAt": {"$gte": since.isoformat()}}
    )
    opened_count = await db.inspector_exposure_events.count_documents(
        {"inspectorId": ctx.user_id, "type": "opened", "at": {"$gte": since.isoformat()}}
    )
    started_bids = await db.quotes.count_documents(
        {"providerUserId": ctx.user_id, "status": "draft", "createdAt": {"$gte": since.isoformat()}}
    )
    submitted_bids = await db.quotes.count_documents(
        {"providerUserId": ctx.user_id,
         "status": {"$in": ["submitted", "sent", "accepted"]},
         "createdAt": {"$gte": since.isoformat()}}
    )

    # Job-level counts (lifetime — kept small, then per-30d slice).
    jobs_completed = await db.inspection_jobs.count_documents(
        {"inspectorId": ctx.user_id, "status": "done"}
    )
    jobs_in_progress = await db.inspection_jobs.count_documents(
        {"inspectorId": ctx.user_id, "status": {"$in": ["claimed", "inspecting"]}}
    )

    # ── Behavioural patterns — pure observational, no scoring ─────────
    # Surface 1-2 actionable observations the operator can read at a glance.
    # The text is deterministic from the funnel ratios — no AI / LLM call.
    patterns: list[dict] = []
    if requests_received > 0:
        open_rate = opened_count / requests_received
        if open_rate < 0.30 and requests_received >= 5:
            patterns.append({
                "code": "low_open_rate",
                "label": "Rarely opens notifications",
                "detail": f"{opened_count} of {requests_received} requests opened ({int(open_rate*100)}%)",
            })
    if started_bids > 0:
        submit_rate = submitted_bids / max(1, started_bids + submitted_bids)
        if submit_rate < 0.5 and (started_bids + submitted_bids) >= 4:
            patterns.append({
                "code": "abandons_bids",
                "label": "Often opens but abandons bids",
                "detail": f"{started_bids} draft · {submitted_bids} submitted ({int(submit_rate*100)}% submit rate)",
            })
    if jobs_completed >= 3 and jobs_in_progress == 0:
        patterns.append({
            "code": "no_active_load",
            "label": "No active inspections right now",
            "detail": f"{jobs_completed} completed lifetime · no current workload",
        })

    # Reports — last 30d
    reports_30d: list[dict] = []
    async for r in db.inspection_reports_v2.find(
        {"inspectorId": ctx.user_id, "submittedAt": {"$gte": since.isoformat()}},
        {"_id": 0, "status": 1, "submittedAt": 1, "createdAt": 1, "overallScore": 1,
         "sections": 1, "recommendation": 1},
    ):
        reports_30d.append(r)

    reports_submitted = sum(1 for r in reports_30d if r.get("status") in ("submitted", "approved", "rejected"))
    reports_approved = sum(1 for r in reports_30d if r.get("status") == "approved")
    reports_rejected = sum(1 for r in reports_30d if r.get("status") == "rejected")

    # Avg duration + avg score + critical/warning rate
    durations: list[float] = []
    scores: list[float] = []
    critical_rates: list[float] = []
    warning_rates: list[float] = []
    activity_by_day: Counter = Counter()
    rec_counter: Counter = Counter()

    for r in reports_30d:
        cs = _parse_iso(r.get("createdAt"))
        ss = _parse_iso(r.get("submittedAt"))
        d = _seconds_between(cs, ss)
        if d > 0:
            durations.append(d)
        if r.get("overallScore") is not None:
            scores.append(float(r["overallScore"]))
        if r.get("recommendation"):
            rec_counter[r["recommendation"]] += 1
        # status rates
        crit = warn = total = 0
        for s in r.get("sections") or []:
            for it in s.get("items") or []:
                total += 1
                st = it.get("status")
                if st == "critical": crit += 1
                elif st == "warning": warn += 1
        if total:
            critical_rates.append(crit / total)
            warning_rates.append(warn / total)
        if ss:
            activity_by_day[ss.date().isoformat()] += 1

    # Top suspicion codes across the inspector's recent timeline events.
    suspicion_codes: Counter = Counter()
    async for ev in db.inspection_timeline_events.find(
        {"actorId": ctx.user_id, "at": {"$gte": since.isoformat()}},
        {"_id": 0, "suspicion": 1},
    ):
        for s in (ev.get("suspicion") or []):
            if s.get("code"):
                suspicion_codes[s["code"]] += 1

    def _avg(xs: list[float]) -> float | None:
        return round(sum(xs) / len(xs), 2) if xs else None

    return {
        "windowDays": 30,
        "funnel": {
            "requestsReceived": requests_received,
            "opened": opened_count,
            "startedBids": started_bids,
            "submittedBids": submitted_bids,
            "completedJobs": jobs_completed,
        },
        "patterns": patterns,
        "totals": {
            "jobsCompleted": jobs_completed,
            "jobsInProgress": jobs_in_progress,
            "reportsSubmitted30d": reports_submitted,
            "reportsApproved30d": reports_approved,
            "reportsRejected30d": reports_rejected,
        },
        "avgDurationSec": _avg(durations),
        "avgScore": _avg(scores),
        "criticalRate": _avg(critical_rates),
        "warningRate": _avg(warning_rates),
        "recommendationMix": dict(rec_counter),
        "topSuspicionCodes": dict(suspicion_codes.most_common(5)),
        "activityByDay": dict(activity_by_day),
    }
