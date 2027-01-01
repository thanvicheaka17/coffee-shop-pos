import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.customer import Customer
from app.models.order import Order
from app.schemas.customer_schemas import CustomerCreate, CustomerUpdate


class CustomerRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, customer_id: uuid.UUID) -> Customer | None:
        return self.db.get(Customer, customer_id)

    def list_orders(
        self, customer_id: uuid.UUID, *, offset: int, limit: int
    ) -> tuple[list[Order], int]:
        belongs_to_customer = Order.customer_id == customer_id
        orders = self.db.scalars(
            select(Order)
            .where(belongs_to_customer)
            .order_by(Order.created_at.desc(), Order.id)
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(
            select(func.count()).select_from(Order).where(belongs_to_customer)
        )
        return orders, total or 0

    def list(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
    ) -> tuple[list[Customer], int]:

        stmt = select(Customer)
        count_stmt = select(func.count()).select_from(Customer)

        if query and query.strip():
            search = query.strip()

            filters = or_(
                Customer.name.icontains(search, autoescape=True),
                Customer.email.icontains(search, autoescape=True),
                Customer.phone.icontains(search, autoescape=True),
            )

            stmt = stmt.where(filters)
            count_stmt = count_stmt.where(filters)

        customers = self.db.scalars(
            stmt.order_by(Customer.name, Customer.id).offset(offset).limit(limit)
        ).all()

        total = self.db.scalar(count_stmt) or 0

        return customers, total

    def create(self, data: CustomerCreate) -> Customer:
        customer = Customer(
            name=data.name,
            email=data.email,
            phone=data.phone,
            notes=data.notes,
        )
        self.db.add(customer)
        self.db.commit()
        return customer

    def update(self, customer: Customer, data: CustomerUpdate) -> Customer:
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(customer, field, value)
        self.db.commit()
        return customer

    def delete(self, customer: Customer) -> None:
        self.db.delete(customer)
        self.db.commit()
