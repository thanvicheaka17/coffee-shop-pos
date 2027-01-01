from fastapi import APIRouter

from app.api.endpoints.auth import router as auth_router
from app.api.endpoints.cart import router as cart_router
from app.api.endpoints.categories import router as categories_router
from app.api.endpoints.customers import router as customers_router
from app.api.endpoints.live import router as live_router
from app.api.endpoints.modifiers import router as modifiers_router
from app.api.endpoints.orders import router as orders_router
from app.api.endpoints.products import router as products_router
from app.api.endpoints.receipts import router as receipts_router
from app.api.endpoints.reports import router as reports_router
from app.api.endpoints.roles import router as roles_router
from app.api.endpoints.settings import router as settings_router
from app.api.endpoints.users import router as users_router
from app.api.endpoints.variants import router as variants_router

router = APIRouter(prefix="/api")

router.include_router(auth_router)
router.include_router(users_router)
router.include_router(roles_router)
router.include_router(products_router)
router.include_router(customers_router)
router.include_router(categories_router)
router.include_router(modifiers_router)
router.include_router(variants_router)
router.include_router(cart_router)
router.include_router(orders_router)
router.include_router(receipts_router)
router.include_router(reports_router)
router.include_router(settings_router)
router.include_router(live_router)
