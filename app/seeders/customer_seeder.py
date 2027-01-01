from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Customer

# Invented names. No phone numbers, because those could belong to real people.
CUSTOMERS = ["Dara", "Sokha", "Chan", "Bopha", "Vanna"]


def seed_customers(session: Session) -> None:
    """Create sample customers. Skipped if any customer exists."""
    if session.scalar(select(Customer.id).limit(1)) is not None:
        print("Customers skipped: some already exist.")
        return

    session.add_all([Customer(name=name, notes="Sample customer") for name in CUSTOMERS])
    print("Customers created.")
