import os

from dotenv import load_dotenv
from fastapi import FastAPI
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

# Register API routers
app.include_router(invoices_router)
app.include_router(dashboard_router)
app.include_router(history_router)


@app.on_event("startup")
def on_startup():
    print("App started. Starting background scheduler...")
    start_scheduler()


@app.get("/api/health")
async def health_check():
    return {"status": "ok", "service": "invoice-intelligence"}
