from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.schemas.common import Text

Currency = Literal["USD", "KHR"]
PaperSize = Literal["58mm", "80mm"]
KhrRoundingRule = Literal["none", "nearest_100", "up_100", "down_100"]


def _no_duplicates(currencies: list[Currency]) -> list[Currency]:
    if len(set(currencies)) != len(currencies):
        raise ValueError("Each currency can only be listed once")
    return currencies


def _known_timezone(name: str) -> str:
    try:
        ZoneInfo(name)
    except (KeyError, ValueError, OSError) as exc:
        raise ValueError(
            "Unknown time zone. Use a name such as Asia/Phnom_Penh"
        ) from exc
    return name


ShopName = Annotated[Text, Field(max_length=150)] | None
ShopAddress = Annotated[Text, Field(max_length=500)] | None
ShopPhone = Annotated[Text, Field(max_length=100)] | None
SupportedCurrencies = Annotated[
    list[Currency], Field(min_length=1), AfterValidator(_no_duplicates)
]
KhrRate = Annotated[int, Field(ge=1, le=100_000)]
OrderPrefix = Annotated[str, Field(pattern=r"^[A-Z0-9]{1,10}$")]
TimeZone = Annotated[Text, AfterValidator(_known_timezone)]


class ShopSettings(BaseModel):
    """Every setting with its default, which applies until an administrator saves a value."""

    shop_name: Annotated[ShopName, Field(description="Shown on receipts")] = None
    shop_address: Annotated[ShopAddress, Field(description="Shown on receipts")] = None
    shop_phone: Annotated[ShopPhone, Field(description="Shown on receipts")] = None
    default_currency: Annotated[
        Currency, Field(description="Currency the POS selects for a new order")
    ] = "USD"
    supported_currencies: Annotated[
        SupportedCurrencies, Field(description="Currencies new orders can use")
    ] = ["USD", "KHR"]
    currency_display: Annotated[
        Literal["symbol", "code"],
        Field(description="Show amounts with a symbol or USD/KHR"),
    ] = "symbol"
    khr_rate: Annotated[
        KhrRate, Field(description="Riel for 1 USD. Used to work out KHR prices")
    ] = 4000
    khr_rounding_rule: Annotated[
        KhrRoundingRule,
        Field(description="Rounding of the final total of new KHR orders"),
    ] = "none"
    product_options: Annotated[
        bool, Field(description="Sell sizes (variants) and extras (modifiers)")
    ] = True
    receipt_paper_size: Annotated[
        PaperSize, Field(description="Receipt paper width")
    ] = "80mm"
    order_prefix: Annotated[
        OrderPrefix, Field(description="Start of new order numbers")
    ] = "ORD"
    timezone: Annotated[TimeZone, Field(description="Time zone of the shop")] = (
        "Asia/Phnom_Penh"
    )


class SettingsUpdate(BaseModel):
    """Settings that are left out keep their value. Only the shop details can be null."""

    model_config = ConfigDict(extra="forbid")

    shop_name: ShopName = None
    shop_address: ShopAddress = None
    shop_phone: ShopPhone = None
    default_currency: Currency = None
    supported_currencies: SupportedCurrencies = None
    currency_display: Literal["symbol", "code"] = None
    khr_rate: KhrRate = None
    khr_rounding_rule: KhrRoundingRule = None
    product_options: Annotated[bool, Field(strict=True)] = None
    receipt_paper_size: PaperSize = None
    order_prefix: OrderPrefix = None
    timezone: TimeZone = None


class SettingResponse(BaseModel):
    key: str
    value: Any
    description: str


class KhrPricesResponse(BaseModel):
    updated: int


class SettingValue(BaseModel):
    value: Any
