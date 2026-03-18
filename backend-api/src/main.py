"""FastAPI application for Invoice Intelligence backend API.

Exposes shared services over HTTP. Workers import shared directly (no HTTP).
Frontend and Admin Next.js apps call this API.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.dependencies import ServiceContainer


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

# CORS — allow frontend and admin origins
allowed_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:3001").split(
    ","
)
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
