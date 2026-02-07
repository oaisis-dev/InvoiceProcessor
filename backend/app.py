import os

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from api.routes.dashboard import router as dashboard_router
from api.routes.invoices import router as invoices_router
from api.routes.processing_history import router as history_router
from scheduler.run_scheduler import start_scheduler

load_dotenv()

app = FastAPI(
    title="Invoice Intelligence API",
    description="AI-powered invoice processing for the restaurant industry",
    version="1.0.0",
)

# CORS — allow frontend dev server
cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def add_legacy_deprecation_header(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/") and not path.startswith("/api/v1"):
        response.headers["X-API-Deprecated"] = "true"
        response.headers["X-API-Deprecated-By"] = "use /api/v1"
    return response

# Register API routers (v1 + legacy aliases)
app.include_router(invoices_router, prefix="/api/v1")
app.include_router(dashboard_router, prefix="/api/v1")
app.include_router(history_router, prefix="/api/v1")

# Legacy paths (hidden from OpenAPI)
app.include_router(invoices_router, prefix="/api", include_in_schema=False)
app.include_router(dashboard_router, prefix="/api", include_in_schema=False)
app.include_router(history_router, prefix="/api", include_in_schema=False)


@app.on_event("startup")
def on_startup():
    print("App started. Starting background scheduler...")
    start_scheduler()


@app.get("/api/health", include_in_schema=False)
@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok", "service": "invoice-intelligence"}
