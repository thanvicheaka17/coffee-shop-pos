from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.permissions.definitions import Permission
from app.schemas.report_schemas import DashboardResponse
from app.schemas.setting_schemas import TimeZone
from app.services.report_service import ReportService

Db = Annotated[Session, Depends(get_db)]
# Far from the limits of datetime, so that adding days can never overflow.
Day = Annotated[date | None, Query(ge=date(2000, 1, 1), le=date(2999, 12, 31))]

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get(
    "/dashboard",
    response_model=DashboardResponse,
    dependencies=[
        Depends(require_permission(Permission.DASHBOARD_VIEW, Permission.ORDERS_VIEW))
    ],
)
def get_dashboard(
    db: Db,
    date_from: Day = None,
    date_to: Day = None,
    timezone: Annotated[TimeZone | None, Query()] = None,
):
    """Order counts, order totals, top products and recent orders. The last 7 days by default.

    Dates are days in `timezone`, the shop's by default, and both are included. Order totals are
    kept apart by currency, leave out cancelled orders, and do not say that a payment was collected.
    """
    return ReportService(db).dashboard(date_from, date_to, timezone)
