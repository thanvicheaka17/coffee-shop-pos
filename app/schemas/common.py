from typing import Annotated, Any

from fastapi import Depends, Query
from pydantic import BaseModel, StringConstraints, model_serializer

# Trimmed, never blank. PostgreSQL text can't hold NUL characters, so they are rejected here.
Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, pattern=r"^[^\x00]+$")
]


class ApiResponse[T](BaseModel):
    success: bool
    data: T | None = None
    error: str | None = None
    message: str | None = None

    @model_serializer(mode="wrap")
    def _omit_empty_fields(self, handler) -> dict[str, Any]:
        return {key: value for key, value in handler(self).items() if value is not None}


class Page[T](BaseModel):
    items: list[T]
    total: int
    page: int
    page_size: int


class Pagination:
    def __init__(
        self,
        page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
        page_size: Annotated[int, Query(ge=1, le=100)] = 20,
        query: Annotated[
            str | None, Query(min_length=1, max_length=255, pattern=r"^[^\x00]+$")
        ] = None,
    ):
        self.page = page
        self.page_size = page_size
        self.query = query

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


PaginationParams = Annotated[Pagination, Depends()]
