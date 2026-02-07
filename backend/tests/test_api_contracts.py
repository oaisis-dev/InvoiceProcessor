import io
from datetime import datetime, timedelta, timezone

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

import api.routes.dashboard as dashboard_routes
import api.routes.invoices as invoices_routes
import api.routes.processing_history as history_routes
from app import app as fastapi_app


class FakeInsertResult:
    def __init__(self, inserted_id: ObjectId):
        self.inserted_id = inserted_id


class FakeUpdateResult:
    def __init__(self, matched_count: int, modified_count: int):
        self.matched_count = matched_count
        self.modified_count = modified_count


class FakeCursor:
    def __init__(self, docs: list[dict]):
        self.docs = list(docs)

    def sort(self, key: str, direction: int):
        reverse = direction == -1
        self.docs.sort(key=lambda d: d.get(key), reverse=reverse)
        return self

    def skip(self, count: int):
        if count <= 0:
            return self
        self.docs = self.docs[count:]
        return self

    def limit(self, count: int):
        if count <= 0:
            self.docs = []
            return self
        self.docs = self.docs[:count]
        return self

    def __iter__(self):
        return iter(self.docs)


class FakeCollection:
    def __init__(self, docs: list[dict]):
        self.docs = list(docs)

    def count_documents(self, query: dict):
        return len(self._filter_docs(query))

    def find(self, query: dict, projection: dict | None = None):
        results = self._filter_docs(query)
        if projection:
            projected = []
            for doc in results:
                entry = {}
                for key, include in projection.items():
                    if not include:
                        continue
                    value = self._get_nested(doc, key)
                    if value is None:
                        continue
                    self._set_nested(entry, key, value)
                projected.append(entry)
            results = projected
        return FakeCursor(results)

    def find_one(self, query: dict, projection: dict | None = None):
        results = self._filter_docs(query)
        if not results:
            return None
        doc = results[0]
        if projection:
            entry = {}
            for key, include in projection.items():
                if not include:
                    continue
                value = self._get_nested(doc, key)
                if value is None:
                    continue
                self._set_nested(entry, key, value)
            return entry
        return doc

    def insert_one(self, doc: dict):
        new_doc = dict(doc)
        new_doc.setdefault("_id", ObjectId())
        self.docs.append(new_doc)
        return FakeInsertResult(new_doc["_id"])

    def update_one(self, query: dict, update: dict):
        results = self._filter_docs(query)
        if not results:
            return FakeUpdateResult(matched_count=0, modified_count=0)
        doc = results[0]
        updates = update.get("$set", {})
        for key, value in updates.items():
            doc[key] = value
        return FakeUpdateResult(matched_count=1, modified_count=len(updates))

    def _filter_docs(self, query: dict):
        if not query:
            return list(self.docs)
        results = []
        for doc in self.docs:
            if self._matches(doc, query):
                results.append(doc)
        return results

    def _matches(self, doc: dict, query: dict):
        for key, value in query.items():
            if key == "_id" and isinstance(value, dict) and "$gte" in value:
                if doc.get("_id") < value["$gte"]:
                    return False
                continue
            if isinstance(value, dict) and "$regex" in value:
                target = self._get_nested(doc, key) or ""
                pattern = value["$regex"].lower()
                if pattern not in str(target).lower():
                    return False
                continue
            if doc.get(key) != value:
                return False
        return True

    def _get_nested(self, doc: dict, dotted: str):
        current = doc
        for part in dotted.split("."):
            if not isinstance(current, dict) or part not in current:
                return None
            current = current[part]
        return current

    def _set_nested(self, doc: dict, dotted: str, value):
        parts = dotted.split(".")
        current = doc
        for part in parts[:-1]:
            current = current.setdefault(part, {})
        current[parts[-1]] = value


class FakeDB:
    def __init__(self, metadata_docs: list[dict], lineitem_docs: list[dict]):
        self.collections = {
            "invoice_metadata": FakeCollection(metadata_docs),
            "invoice_lineitems": FakeCollection(lineitem_docs),
        }

    def __getitem__(self, name: str):
        return self.collections[name]


def _build_fake_db():
    now = datetime.now(timezone.utc)
    yesterday = now - timedelta(days=1)

    doc_ready = {
        "_id": ObjectId.from_datetime(now),
        "file_id": "file-ready",
        "original_filename": "ready.pdf",
        "stored_filename": "ready.pdf",
        "status": "ready_for_review",
        "metadata": {
            "Vendor Information": {"name": "Sysco"},
            "Invoice Information": {"number": "INV-100", "date": "2024-01-15", "total": "120.50"},
        },
        "line_items": [],
    }
    doc_processing = {
        "_id": ObjectId.from_datetime(yesterday),
        "file_id": "file-processing",
        "original_filename": "processing.pdf",
        "stored_filename": "processing.pdf",
        "status": "processing",
        "metadata": {
            "Vendor Information": {"name": "US Foods"},
            "Invoice Information": {"number": "INV-200", "date": "2024-01-14", "total": "210.00"},
        },
        "line_items": [],
    }
    doc_exported = {
        "_id": ObjectId(),
        "file_id": "file-exported",
        "original_filename": "exported.pdf",
        "stored_filename": "exported.pdf",
        "status": "pushed_to_excel",
        "metadata": {
            "Vendor Information": {"name": "Produce Co"},
            "Invoice Information": {"number": "INV-300", "date": "2024-01-10", "total": "75.00"},
        },
        "line_items": [],
    }

    line_items = [
        {"_id": ObjectId(), "invoice_id": str(doc_ready["_id"]), "description": "Apples", "amount": 10.0}
    ]

    return FakeDB([doc_ready, doc_processing, doc_exported], line_items), doc_ready, doc_processing, doc_exported


@pytest.fixture
def client(monkeypatch, tmp_path):
    fake_db, doc_ready, doc_processing, doc_exported = _build_fake_db()

    monkeypatch.setattr(dashboard_routes, "db", fake_db)
    monkeypatch.setattr(invoices_routes, "db", fake_db)
    monkeypatch.setattr(history_routes, "db", fake_db)

    monkeypatch.setattr(invoices_routes, "UPLOAD_DIR", str(tmp_path))

    def _noop():
        return None

    monkeypatch.setattr("app.start_scheduler", _noop, raising=False)

    with TestClient(fastapi_app) as test_client:
        test_client.docs = {
            "ready": doc_ready,
            "processing": doc_processing,
            "exported": doc_exported,
        }
        yield test_client


def test_dashboard_stats_contract(client):
    response = client.get("/api/dashboard/stats")
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    data = payload["data"]

    required_keys = {
        "total_invoices",
        "processed_today",
        "pending_review",
        "approved",
        "failed",
        "processing",
        "queued",
        "uploaded",
        "cancelled",
        "exported",
    }
    assert required_keys.issubset(data.keys())
    assert isinstance(data["total_invoices"], int)


def test_list_invoices_contract(client):
    response = client.get("/api/invoices?limit=2")
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    assert "meta" in payload
    assert "pagination" in payload["meta"]

    invoices = payload["data"]
    assert isinstance(invoices, list)
    assert len(invoices) == 2

    for invoice in invoices:
        assert "id" in invoice
        assert "invoice_id" in invoice
        assert "vendor_name" in invoice
        assert "invoice_date" in invoice
        assert "total_amount" in invoice
        assert "status" in invoice

    statuses = {invoice["status"] for invoice in invoices}
    assert "exported" in statuses


def test_invoice_detail_contract(client):
    invoice_id = str(client.docs["ready"]["_id"])
    response = client.get(f"/api/invoices/{invoice_id}")
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    invoice = payload["data"]

    assert invoice["id"] == invoice_id
    assert invoice["status"] == "ready_for_review"
    assert "metadata" in invoice
    assert "line_items" in invoice


def test_processing_history_contract(client):
    response = client.get("/api/processing-history")
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    assert "meta" in payload
    assert "pagination" in payload["meta"]

    history = payload["data"]
    assert isinstance(history, list)
    assert history

    record = history[0]
    assert "id" in record
    assert "invoice_id" in record
    assert "vendor_name" in record
    assert "invoice_date" in record
    assert "status" in record


def test_invoice_status_contract(client):
    invoice_id = str(client.docs["processing"]["_id"])
    response = client.get(f"/api/invoices/{invoice_id}/status")
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    status = payload["data"]
    assert status["id"] == invoice_id
    assert status["status"] == "processing"


def test_upload_contract(client):
    file_bytes = io.BytesIO(b"%PDF-1.4 test")
    response = client.post(
        "/api/invoices/upload",
        files={
            "files": (
                "invoice.pdf",
                file_bytes,
                "application/pdf",
            )
        },
    )
    assert response.status_code == 200
    payload = response.json()

    assert "data" in payload
    data = payload["data"]
    assert "accepted" in data
    assert "rejected" in data
    assert "results" in data
    assert data["accepted"] == 1
    assert data["rejected"] == 0

    result = data["results"][0]
    assert result["status"] == "uploaded"
