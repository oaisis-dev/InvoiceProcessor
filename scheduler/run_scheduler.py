from os import pipe
from apscheduler.schedulers.background import BackgroundScheduler
from scheduler.jobs import pipeline

scheduler = BackgroundScheduler()
def start_scheduler():
    scheduler.add_job(pipeline, 'interval', minutes=5)
    scheduler.start()