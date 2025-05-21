from fastapi import FastAPI
#from api import router as api_router
from scheduler.run_scheduler import start_scheduler

app = FastAPI()
#app.include_router(api_router, prefix="/api")

@app.on_event("startup")
def on_startup():
    print("🚀 App started. Starting background scheduler...")
    start_scheduler()