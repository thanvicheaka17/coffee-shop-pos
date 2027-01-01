import uuid

from sqlalchemy import BigInteger, cast, func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.order import Order, OrderItem, OrderStatusHistory, order_number_seq
from app.schemas.order_schemas import OrderFilters


class OrderRepository:
    def __init__(self, db: Session):
        self.db = db

    def list(
        self,
        filters: OrderFilters,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
    ) -> tuple[list[Order], int]:
        conditions = [
            getattr(Order, field) == value
            for field in (
                "status",
                "order_type",
                "currency",
                "cashier_id",
                "customer_id",
            )
            if (value := getattr(filters, field)) is not None
        ]
        if filters.date_from is not None:
            conditions.append(Order.created_at >= filters.date_from)
        if filters.date_to is not None:
            conditions.append(Order.created_at < filters.date_to)
        if query and query.strip():
            search = query.strip()
            conditions.append(
                or_(
                    Order.order_number.icontains(search, autoescape=True),
                    Order.customer_name.icontains(search, autoescape=True),
                )
            )

        orders = self.db.scalars(
            select(Order)
            .where(*conditions)
            .options(joinedload(Order.cashier))
            .order_by(Order.created_at.desc(), Order.id)
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(
            select(func.count()).select_from(Order).where(*conditions)
        )
        return orders, total or 0

    def get(self, order_id: uuid.UUID) -> Order | None:
        """The order with everything its details need."""
        return self.db.scalar(
            select(Order)
            .where(Order.id == order_id)
            .options(
                joinedload(Order.cashier),
                selectinload(Order.items).options(
                    selectinload(OrderItem.modifiers), joinedload(OrderItem.product)
                ),
                selectinload(Order.status_history).joinedload(
                    OrderStatusHistory.changed_by_user
                ),
            )
            .execution_options(populate_existing=True)
        )

    def get_for_update(self, order_id: uuid.UUID) -> Order | None:
        """Lock the order, so that status changes at the same moment happen one by one."""
        return self.db.scalar(
            select(Order)
            .where(Order.id == order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    def get_by_idempotency_key(self, key: str) -> Order | None:
        return self.db.scalar(select(Order).where(Order.idempotency_key == key))

    def next_number(self) -> int:
        """The Unix time in seconds, or the next free number if that second is already taken."""
        # Until the commit, so that orders made at the same moment get their numbers one by one.
        self.db.execute(
            select(func.pg_advisory_xact_lock(func.hashtext(order_number_seq.name)))
        )
        now = cast(
            func.floor(func.extract("epoch", func.clock_timestamp())), BigInteger
        )
        number = func.greatest(order_number_seq.next_value(), now)
        return self.db.scalar(select(func.setval(order_number_seq.name, number)))

    def add(self, item: Order | OrderStatusHistory) -> None:
        self.db.add(item)
