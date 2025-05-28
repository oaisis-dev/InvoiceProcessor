import os
import sys
import logging
from unittest import mock, TestCase
import importlib


# Setup logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "test.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

class TestConnection(TestCase):

    # Test that default environment variables are used when none are set
    @mock.patch("pymongo.MongoClient")
    @mock.patch("dotenv.load_dotenv")
    def test_default_env_vars(self, mock_load_dotenv, mock_mongo_client):
        logging.info("Clearing environment variables for default test...")
        os.environ.pop("MONGO_URI", None)
        os.environ.pop("MONGO_DB", None)
        if "db.connection" in sys.modules:
            logging.info("Removing db.connection from sys.modules to force reload...")
            del sys.modules["db.connection"]
        logging.info("Importing db.connection module...")
        connection = importlib.import_module("db.connection")
        logging.info("Asserting load_dotenv was called once...")
        mock_load_dotenv.assert_called_once()
        logging.info("Asserting MongoClient was called with default URI...")
        mock_mongo_client.assert_called_with("mongodb://localhost:27017/")
        logging.info("Asserting DB_NAME, client, and db are set to defaults...")
        self.assertEqual(connection.DB_NAME, "invoice_db")
        self.assertEqual(connection.client, mock_mongo_client.return_value)
        self.assertEqual(connection.db, mock_mongo_client.return_value["invoice_db"])
        logging.info("Default environment variable test passed.")

    # Test cases for db.connection module using mocked environment variables and MongoDB client
    @mock.patch("pymongo.MongoClient")
    @mock.patch("dotenv.load_dotenv")
    def test_custom_env_vars(self, mock_load_dotenv, mock_mongo_client):
        logging.info("Setting custom environment variables for test...")
        os.environ["MONGO_URI"] = "mongodb://testhost:12345/"
        os.environ["MONGO_DB"] = "test_db"
        if "db.connection" in sys.modules:
            logging.info("Removing db.connection from sys.modules to force reload...")
            del sys.modules["db.connection"]
        logging.info("Importing db.connection module...")
        connection = importlib.import_module("db.connection")
        logging.info("Asserting load_dotenv was called once...")
        mock_load_dotenv.assert_called_once()
        logging.info("Asserting MongoClient was called with custom URI...")
        mock_mongo_client.assert_called_with("mongodb://testhost:12345/")
        logging.info("Asserting DB_NAME, client, and db are set to custom values...")
        self.assertEqual(connection.DB_NAME, "test_db")
        self.assertEqual(connection.client, mock_mongo_client.return_value)
        self.assertEqual(connection.db, mock_mongo_client.return_value["test_db"])
        logging.info("Custom environment variable test passed.")