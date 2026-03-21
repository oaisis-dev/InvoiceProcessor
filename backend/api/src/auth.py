"""Authentication helpers for backend-api.

Two auth modes:
- Org user: Clerk JWT with org_id claim
- Platform admin: Admin session JWT verified against platform_admins table
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field

import jwt
from fastapi import HTTPException, Request
from shared.repositories.platform_admin_repo import PlatformAdminRepository


@dataclass
class OrgAuthContext:
    org_id: str
    user_id: str
    role: str


@dataclass
class AdminAuthContext:
    admin_id: str
    email: str
    display_name: str | None = None
    permissions: list[str] = field(default_factory=list)


def _extract_bearer_token(request: Request) -> str:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    return auth_header[7:]


async def require_org_auth(request: Request) -> OrgAuthContext:
    """Verify Clerk JWT and extract org context.

    Uses CLERK_JWT_SECRET to verify tokens. If UNSAFE_SKIP_JWT_VERIFICATION=true
    is set (dev only), tokens are decoded without signature verification.
    """
    token = _extract_bearer_token(request)

    skip_verification = os.getenv("UNSAFE_SKIP_JWT_VERIFICATION", "").lower() == "true"
    clerk_secret = os.getenv("CLERK_JWT_SECRET", "")

    try:
        if skip_verification:
            claims = jwt.decode(token, options={"verify_signature": False})
        elif clerk_secret:
            claims = jwt.decode(token, clerk_secret, algorithms=["HS256", "RS256"])
        else:
            raise HTTPException(
                status_code=500,
                detail="Auth not configured: set CLERK_JWT_SECRET or UNSAFE_SKIP_JWT_VERIFICATION",
            )
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}") from e

    clerk_user_id = claims.get("sub")
    if not clerk_user_id:
        raise HTTPException(status_code=401, detail="Missing user_id (sub) in token")

    # Prefer internal user UUID from X-User-Id header (set by frontend proxy
    # after resolving Clerk external ID → users.id). Fall back to JWT sub
    # (Clerk external ID) for backwards compatibility.
    user_id = request.headers.get("X-User-Id") or clerk_user_id

    # Prefer org_id from JWT claims; fall back to X-Org-Id header set by
    # the frontend/admin proxy (Clerk session JWTs don't include org_id).
    org_id = claims.get("org_id") or request.headers.get("X-Org-Id")
    role = claims.get("role") or request.headers.get("X-User-Role", "staff")

    if not org_id:
        raise HTTPException(status_code=401, detail="Missing org_id in token or X-Org-Id header")

    return OrgAuthContext(org_id=org_id, user_id=user_id, role=role)


async def require_admin_auth(request: Request) -> AdminAuthContext:
    """Verify admin session JWT.

    Admin tokens are issued by the admin app's Google OAuth flow.
    """
    token = _extract_bearer_token(request)
    admin_secret = os.getenv("ADMIN_JWT_SECRET", "")
    if not admin_secret:
        raise HTTPException(status_code=500, detail="Admin auth not configured")

    try:
        claims = jwt.decode(token, admin_secret, algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid admin token: {e}") from e

    return AdminAuthContext(
        admin_id=claims.get("admin_id", ""),
        email=claims.get("email", ""),
    )


async def require_admin_auth_with_permissions(request: Request) -> AdminAuthContext:
    """Verify admin JWT and load permissions from platform_admins table.

    Returns enriched AdminAuthContext with permissions and display_name.
    Raises 403 if admin is not found or not active.
    """
    ctx = await require_admin_auth(request)

    db = request.app.state.container.db
    repo = PlatformAdminRepository(db)
    admin = repo.get_by_email(ctx.email)

    if not admin or not admin.get("is_active", False):
        raise HTTPException(status_code=403, detail="Not an active platform admin")

    return AdminAuthContext(
        admin_id=admin["id"],
        email=admin["email"],
        display_name=admin.get("display_name"),
        permissions=admin.get("permissions") or [],
    )


def check_permission(ctx: AdminAuthContext, perm: str) -> None:
    """Raise 403 if admin lacks the given permission.

    `manage_platform` acts as superadmin and satisfies any permission check.
    Call this in route handlers after getting ctx from require_admin_auth_with_permissions.
    """
    if perm not in ctx.permissions and "manage_platform" not in ctx.permissions:
        raise HTTPException(status_code=403, detail=f"Missing permission: {perm}")
