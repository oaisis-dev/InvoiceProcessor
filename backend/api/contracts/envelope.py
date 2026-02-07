from typing import Any, Generic, TypeVar

from pydantic import BaseModel

T = TypeVar("T")


class PaginationMeta(BaseModel):
    total: int
    skip: int
    limit: int
    has_more: bool


class ApiMeta(BaseModel):
    pagination: PaginationMeta | None = None


class ApiResponse(BaseModel, Generic[T]):
    data: T
    meta: ApiMeta | None = None


class ApiErrorDetail(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ApiError(BaseModel):
    error: ApiErrorDetail
