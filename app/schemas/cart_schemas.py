import json
from typing import Any

from pydantic import BaseModel, field_validator

MAX_CART_BYTES = 1_000_000


class CartResponse(BaseModel):
    data: dict[str, Any] | None


class CartSave(BaseModel):
    data: dict[str, Any]

    @field_validator("data")
    @classmethod
    def can_be_stored(cls, data: dict[str, Any]) -> dict[str, Any]:
        # PostgreSQL cannot store NaN or a null character in JSON.
        text = json.dumps(data, allow_nan=False)
        if "\\u0000" in text:
            raise ValueError("The cart contains a null character")
        if len(text) > MAX_CART_BYTES:
            raise ValueError("The cart is too large")
        return data
