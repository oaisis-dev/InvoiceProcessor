"""FastAPI application for Invoice Intelligence backend API.

Exposes shared services over HTTP. Workers import shared directly (no HTTP).
Frontend and Admin Next.js apps call this API.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Load .env file for local development. In production (Cloud Run), env vars are
# injected by the runtime and load_dotenv() is a no-op.
load_dotenv()

from src.dependencies import ServiceContainer
from src.routes.admin import router as admin_router
from src.routes.canonical_fields import router as fields_router
from src.routes.categories import router as categories_router
from src.routes.format_options import router as format_options_router
from src.routes.normalization_settings import router as settings_router
from src.routes.notifications import router as notifications_router
from src.routes.public.contact import router as public_contact_router
from src.routes.recommendations import router as recommendations_router
from src.routes.review import router as review_router
from src.routes.system.config import router as system_config_router
from src.routes.system.recommendations import router as system_rec_router
from src.routes.term_mappings import router as mappings_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Initialize shared dependencies on startup."""
    container = ServiceContainer.from_env()
    app.state.container = container
    yield


app = FastAPI(
    title="Invoice Intelligence API",
    version="0.1.0",
    lifespan=lifespan,
)

# Org routes
app.include_router(fields_router)
app.include_router(mappings_router)
app.include_router(categories_router)
app.include_router(settings_router)
app.include_router(recommendations_router)
app.include_router(format_options_router)
app.include_router(review_router)
app.include_router(notifications_router)

# System routes (platform admin)
app.include_router(system_config_router)
app.include_router(system_rec_router)

# Admin routes (platform admin panel)
app.include_router(admin_router)

# Public routes (no auth)
app.include_router(public_contact_router, prefix="/api/public", tags=["public"])

# CORS — allow frontend and admin origins
allowed_origins = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:3001").split(",")
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
