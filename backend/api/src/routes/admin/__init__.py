"""Admin route modules — /api/admin/* (platform admin only)."""

from fastapi import APIRouter

from src.routes.admin.admins import router as admins_router
from src.routes.admin.audit_logs import router as audit_logs_router
from src.routes.admin.contact_requests import router as contact_requests_router
from src.routes.admin.me import router as me_router
from src.routes.admin.notifications import router as notifications_router
from src.routes.admin.organizations import router as organizations_router
from src.routes.admin.settings import router as settings_router
from src.routes.admin.stats import router as stats_router
from src.routes.admin.subscriptions import router as subscriptions_router
from src.routes.admin.users import router as users_router

router = APIRouter(prefix="/api/admin", tags=["admin"])

router.include_router(me_router)
router.include_router(admins_router)
router.include_router(organizations_router)
router.include_router(users_router)
router.include_router(audit_logs_router)
router.include_router(subscriptions_router)
router.include_router(settings_router)
router.include_router(stats_router)
router.include_router(contact_requests_router)
router.include_router(notifications_router)
