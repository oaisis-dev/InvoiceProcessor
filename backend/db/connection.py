import logging
import os

from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.database import Database

# Setup logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "connection.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

load_dotenv()

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/")
DB_NAME = os.getenv("MONGO_DB", "invoice_db")

logging.info(f"Connecting to MongoDB at {MONGO_URI}, database: {DB_NAME}")
client: MongoClient = MongoClient(MONGO_URI)
db: Database = client[DB_NAME]
logging.info("MongoDB connection established successfully.")
