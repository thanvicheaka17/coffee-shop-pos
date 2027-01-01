import uuid

from sqlalchemy.orm import Session

from app.core.exceptions import not_found
from app.models.customer import Customer
from app.models.order import Order
from app.repositories.customer_repository import CustomerRepository
from app.schemas.customer_schemas import CustomerCreate, CustomerUpdate


class CustomerService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = CustomerRepository(db)

    def get(self, customer_id: uuid.UUID) -> Customer:
        customer = self.repository.get(customer_id)
        if customer is None:
            raise not_found("Customer not found")
        return customer

    def list_orders(
        self, customer_id: uuid.UUID, *, offset: int, limit: int
    ) -> tuple[list[Order], int]:
        self.get(customer_id)
        return self.repository.list_orders(customer_id, offset=offset, limit=limit)

    def list(
        self, *, offset: int, limit: int, query: str | None
    ) -> tuple[list[Customer], int]:
        return self.repository.list(offset=offset, limit=limit, query=query)

    def create(self, data: CustomerCreate) -> Customer:
        return self.repository.create(data)

    def update(self, customer_id: uuid.UUID, data: CustomerUpdate) -> Customer:
        return self.repository.update(self.get(customer_id), data)

    def delete(self, customer_id: uuid.UUID) -> None:
        self.repository.delete(self.get(customer_id))
