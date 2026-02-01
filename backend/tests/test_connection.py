import importlib
import os
import sys
from unittest import TestCase, mock


class TestConnection(TestCase):

    # Test that default environment variables are used when none are set
    @mock.patch("pymongo.MongoClient")
    @mock.patch("dotenv.load_dotenv")
    def test_default_env_vars(self, mock_load_dotenv, mock_mongo_client):
        os.environ.pop("MONGO_URI", None)
        os.environ.pop("MONGO_DB", None)
        if "db.connection" in sys.modules:
            del sys.modules["db.connection"]
        connection = importlib.import_module("db.connection")
        mock_load_dotenv.assert_called_once()
        mock_mongo_client.assert_called_with("mongodb://localhost:27017/")
        self.assertEqual(connection.DB_NAME, "invoice_db")
        self.assertEqual(connection.client, mock_mongo_client.return_value)
        self.assertEqual(connection.db, mock_mongo_client.return_value["invoice_db"])

    # Test cases for db.connection module using mocked environment variables and MongoDB client
    @mock.patch("pymongo.MongoClient")
    @mock.patch("dotenv.load_dotenv")
    def test_custom_env_vars(self, mock_load_dotenv, mock_mongo_client):
        os.environ["MONGO_URI"] = "mongodb://testhost:12345/"
        os.environ["MONGO_DB"] = "test_db"
        if "db.connection" in sys.modules:
            del sys.modules["db.connection"]
        connection = importlib.import_module("db.connection")
        mock_load_dotenv.assert_called_once()
        mock_mongo_client.assert_called_with("mongodb://testhost:12345/")
        self.assertEqual(connection.DB_NAME, "test_db")
        self.assertEqual(connection.client, mock_mongo_client.return_value)
        self.assertEqual(connection.db, mock_mongo_client.return_value["test_db"])
