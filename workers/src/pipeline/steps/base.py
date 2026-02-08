"""PipelineStep Protocol — interface for all processing pipeline steps."""

from __future__ import annotations

from typing import Protocol

from src.domain.models import InvoiceRecord


class PipelineStep(Protocol):
    stage_name: str
    progress_weight: int  # portion of 0-100 scale

    async def should_run(self, invoice: InvoiceRecord) -> bool: ...

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord: ...
