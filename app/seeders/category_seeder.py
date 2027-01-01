from slugify import slugify
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Category

CATEGORIES = ["Coffee", "Tea", "Smoothies", "Bakery"]


def seed_categories(session: Session) -> None:
    """Create the starter categories. Skipped if any category exists."""
    if session.scalar(select(Category.id).limit(1)) is not None:
        print("Categories skipped: some already exist.")
        return

    for position, name in enumerate(CATEGORIES):
        session.add(Category(name=name, slug=slugify(name), sort_order=position))
    print("Categories created.")
