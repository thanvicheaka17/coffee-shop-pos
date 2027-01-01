"""Import every model here so relationships resolve and Alembic sees every table."""

from app.models.audit_log import AuditLog
from app.models.base import Base
from app.models.category import Category
from app.models.customer import Customer
from app.models.modifier import Modifier, ModifierGroup, ProductModifierGroup
from app.models.order import Order, OrderItem, OrderItemModifier, OrderStatusHistory
from app.models.product import Product
from app.models.product_price import ProductPrice
from app.models.product_variant import ProductVariant
from app.models.refresh_token import RefreshToken
from app.models.role import Role
from app.models.saved_cart import SavedCart
from app.models.setting import Setting
from app.models.user import User

__all__ = [
    "AuditLog",
    "Base",
    "Category",
    "Customer",
    "Modifier",
    "ModifierGroup",
    "Order",
    "OrderItem",
    "OrderItemModifier",
    "OrderStatusHistory",
    "Product",
    "ProductModifierGroup",
    "ProductPrice",
    "ProductVariant",
    "RefreshToken",
    "Role",
    "SavedCart",
    "Setting",
    "User",
]
