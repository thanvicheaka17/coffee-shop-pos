from sqlalchemy import func, select

from app.models import Category, Customer, ModifierGroup, Product
from app.seeders.category_seeder import CATEGORIES, seed_categories
from app.seeders.customer_seeder import CUSTOMERS, seed_customers
from app.seeders.modifier_seeder import OPTIONS, seed_modifiers
from app.seeders.product_seeder import PRODUCTS, seed_products


def test_starter_data_can_be_sold_and_is_created_once(db, client, make_user, headers):
    for _ in range(2):
        seed_categories(db)
        seed_modifiers(db)
        seed_products(db)
        seed_customers(db)
    db.commit()
    for model, expected in (
        (Category, len(CATEGORIES)),
        (ModifierGroup, len(OPTIONS)),
        (Product, sum(map(len, PRODUCTS.values()))),
        (Customer, len(CUSTOMERS)),
    ):
        assert db.scalar(select(func.count(model.id))) == expected
    latte = db.scalars(select(Product).where(Product.name == "Latte")).one()
    assert [link.group.name for link in latte.modifier_group_links] == list(OPTIONS)

    auth = headers(make_user())
    croissant = db.scalars(
        select(Product.id).where(Product.name == "Butter croissant")
    ).one()
    for currency in ("USD", "KHR"):
        response = client.post(
            "/api/orders",
            headers=auth,
            json={
                "customer_type": "walk_in",
                "order_type": "takeaway",
                "currency": currency,
                "items": [{"product_id": str(croissant), "quantity": 1}],
            },
        )
        assert response.status_code == 201, response.text
