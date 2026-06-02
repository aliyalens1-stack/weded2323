"""app.admin.router — Sprint 21 C12A aggregate router.

Собирает все admin-endpoints из C12A-подмодулей.

В server.py регистрируется через `app.include_router(admin_router)` ДО
catch-all proxy_to_nestjs.

Sprint 22 (E2 audit fill-in): добавлены entities + marketplace_oversight +
domain_views для закрытия дыр в admin SPA.
"""
from fastapi import APIRouter

from app.admin.controls import router as controls_router
from app.admin.dashboard import router as dashboard_router
from app.admin.forecast import router as forecast_router
from app.admin.entities import router as entities_router
from app.admin.marketplace_oversight import router as marketplace_oversight_router
from app.admin.provider_operations import router as provider_operations_router
from app.admin.domain_views import router as domain_views_router
from app.admin.compat_aliases import router as compat_aliases_router


router = APIRouter()
router.include_router(dashboard_router)
router.include_router(forecast_router)
router.include_router(controls_router)
router.include_router(entities_router)
router.include_router(marketplace_oversight_router)
router.include_router(provider_operations_router)
router.include_router(domain_views_router)
router.include_router(compat_aliases_router)
