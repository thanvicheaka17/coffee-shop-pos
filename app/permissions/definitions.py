"""Every permission identifier. Roles store these strings in roles.permissions."""

from enum import StrEnum


class Permission(StrEnum):
    USERS_MANAGE = "users.manage"
    ROLES_MANAGE = "roles.manage"

    CATEGORIES_VIEW = "categories.view"
    CATEGORIES_MANAGE = "categories.manage"
    PRODUCTS_VIEW = "products.view"
    PRODUCTS_MANAGE = "products.manage"
    VARIANTS_VIEW = "variants.view"
    VARIANTS_MANAGE = "variants.manage"
    MODIFIERS_VIEW = "modifiers.view"
    MODIFIERS_MANAGE = "modifiers.manage"

    CUSTOMERS_VIEW = "customers.view"
    CUSTOMERS_MANAGE = "customers.manage"

    ORDERS_CREATE = "orders.create"
    ORDERS_VIEW = "orders.view"
    ORDERS_UPDATE_STATUS = "orders.update_status"
    ORDERS_MANAGE = "orders.manage"
    ORDERS_CANCEL = "orders.cancel"
    RECEIPTS_VIEW = "receipts.view"

    DASHBOARD_VIEW = "dashboard.view"
    REPORTS_VIEW = "reports.view"
    SETTINGS_MANAGE = "settings.manage"
    AUDIT_LOGS_VIEW = "audit_logs.view"


ADMIN_ROLE_SLUG = "admin"

ADMIN_PERMISSIONS: tuple[Permission, ...] = tuple(Permission)

CASHIER_PERMISSIONS: tuple[Permission, ...] = (
    Permission.CATEGORIES_VIEW,
    Permission.PRODUCTS_VIEW,
    Permission.VARIANTS_VIEW,
    Permission.MODIFIERS_VIEW,
    Permission.CUSTOMERS_VIEW,
    Permission.ORDERS_CREATE,
    Permission.ORDERS_VIEW,
    Permission.ORDERS_UPDATE_STATUS,
    Permission.RECEIPTS_VIEW,
)
