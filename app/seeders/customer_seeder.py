from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Customer

CUSTOMERS = [
    {"name": "Dara", "phone": "012345678", "email": "dara@gmail.com"},
    {"name": "Sokha", "phone": "012345678", "email": "sokha@gmail.com"},
    {"name": "Chan", "phone": "012345678", "email": "chan@gmail.com"},
    {"name": "Bopha", "phone": "012345678", "email": "bopha@gmail.com"},
    {"name": "Vanna", "phone": "012345678", "email": "vanna@gmail.com"},
]


def seed_customers(session: Session) -> None:
    """Create sample customers. Skipped if any customer exists."""

    if session.scalar(select(Customer.id).limit(1)) is not None:
        print("Customers skipped: some already exist.")
        return

    try:
        session.add_all([Customer(**customer) for customer in CUSTOMERS])

        session.commit()
        print("Customers created.")

    except Exception as e:
        session.rollback()
        print(f"Error creating customers: {e}")
        raise
