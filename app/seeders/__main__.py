"""Run every seeder in one transaction: python -m app.seeders"""

from app.core.database import SessionLocal
from app.seeders.admin_seeder import seed_admin
from app.seeders.category_seeder import seed_categories
from app.seeders.customer_seeder import seed_customers
from app.seeders.modifier_seeder import seed_modifiers
from app.seeders.product_seeder import seed_products
from app.seeders.role_seeder import seed_roles


def main() -> None:
    with SessionLocal.begin() as session:
        seed_roles(session)
        seed_admin(session)
        # Products use the categories and modifier groups, so they come after them.
        seed_categories(session)
        seed_modifiers(session)
        seed_products(session)
        seed_customers(session)
    print("Seeding complete.")


if __name__ == "__main__":
    main()
