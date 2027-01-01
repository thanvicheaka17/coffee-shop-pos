from decimal import Decimal
from typing import NamedTuple

from slugify import slugify
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Category,
    ModifierGroup,
    Product,
    ProductModifierGroup,
    ProductPrice,
    ProductVariant,
)
from app.seeders.modifier_seeder import EXTRAS, SUGAR


class Item(NamedTuple):
    name: str
    usd: str
    khr: str
    photo: str  # Unsplash photo id
    large: tuple[str, str] | None = None  # USD and KHR price of the large size


PRODUCTS = {
    "coffee": [
        Item("Espresso", "1.25", "5000", "1510591509098-f4fdc6d0ff04"),
        Item(
            "Americano", "1.75", "7000", "1521302080334-4bebac2763a6", ("2.25", "9000")
        ),
        Item(
            "Cappuccino",
            "2.25",
            "9000",
            "1572442388796-11668a67e53d",
            ("2.75", "11000"),
        ),
        Item("Latte", "2.25", "9000", "1509042239860-f550ce710b93", ("2.75", "11000")),
        Item(
            "Iced milk coffee",
            "2.00",
            "8000",
            "1461023058943-07fcbe16d735",
            ("2.50", "10000"),
        ),
        Item("Mocha", "2.50", "10000", "1485808191679-5f86510681a2", ("3.00", "12000")),
        Item(
            "Flat white",
            "2.25",
            "9000",
            "1577968897966-3d4325b36b61",
            ("2.75", "11000"),
        ),
        Item(
            "Iced latte",
            "2.50",
            "10000",
            "1592663527359-cf6642f54cff",
            ("3.00", "12000"),
        ),
        Item(
            "Caramel macchiato",
            "2.75",
            "11000",
            "1517701604599-bb29b565090c",
            ("3.25", "13000"),
        ),
        Item(
            "Cold brew", "2.25", "9000", "1517959105821-eaf2591984ca", ("2.75", "11000")
        ),
        Item("Mocha frappe", "3.00", "12000", "1577805947697-89e18249d767"),
        Item(
            "Hot chocolate",
            "2.25",
            "9000",
            "1542990253-0d0f5be5f0ed",
            ("2.75", "11000"),
        ),
    ],
    "tea": [
        Item(
            "Jasmine green tea",
            "1.50",
            "6000",
            "1564890369478-c89ca6d9cde9",
            ("2.00", "8000"),
        ),
        Item(
            "Lemon iced tea",
            "1.50",
            "6000",
            "1556679343-c7306c1976bc",
            ("2.00", "8000"),
        ),
        Item(
            "Thai milk tea",
            "2.00",
            "8000",
            "1558857563-b371033873b8",
            ("2.50", "10000"),
        ),
        Item(
            "Matcha latte",
            "2.50",
            "10000",
            "1515823064-d6e0c04616a7",
            ("3.00", "12000"),
        ),
        Item("Black tea", "1.25", "5000", "1576092768241-dec231879fc3"),
        Item("Peppermint tea", "1.50", "6000", "1627435601361-ec25f5b1d0e5"),
        Item(
            "Hot milk tea", "1.75", "7000", "1544787219-7f47ccb76574", ("2.25", "9000")
        ),
        Item(
            "Strawberry iced tea",
            "2.00",
            "8000",
            "1497534446932-c925b458314e",
            ("2.50", "10000"),
        ),
    ],
    "smoothies": [
        Item("Mango smoothie", "2.50", "10000", "1623065422902-30a2d299bbe4"),
        Item("Passion fruit smoothie", "2.50", "10000", "1534353473418-4cfa6c56fd38"),
        Item("Avocado smoothie", "2.75", "11000", "1610970881699-44a5587cabec"),
        Item("Strawberry smoothie", "2.50", "10000", "1502741224143-90386d7f8c82"),
        Item("Mixed berry smoothie", "2.75", "11000", "1553530666-ba11a7da3888"),
        Item("Chocolate milkshake", "2.75", "11000", "1572490122747-3968b75cc699"),
    ],
    "bakery": [
        Item("Butter croissant", "1.75", "7000", "1555507036-ab1f4038808a"),
        Item("Banana bread", "1.50", "6000", "1632931057819-4eefffa8e007"),
        Item("Chocolate muffin", "1.75", "7000", "1607958996333-41aef7caefaa"),
        Item("Chocolate chip cookie", "1.00", "4000", "1558961363-fa8fdf82db35"),
        Item("Chocolate brownie", "1.75", "7000", "1606313564200-e75d5e30476c"),
        Item("Cinnamon roll", "2.00", "8000", "1509365465985-25d11c17e812"),
        Item("Glazed donut", "1.50", "6000", "1551024601-bec78aea704b"),
        Item("Blueberry cheesecake", "2.75", "11000", "1533134242443-d4fd215305ad"),
        Item("Chocolate cake", "2.75", "11000", "1578985545062-69928b1d9587"),
        Item("Tiramisu", "3.00", "12000", "1571877227200-a0d98ea607e9"),
        Item("Toasted sandwich", "2.50", "10000", "1528735602780-2552fd46c7af"),
    ],
}

# Modifier groups of each category, in display order.
MODIFIER_GROUPS = {
    "coffee": [SUGAR, EXTRAS],
    "tea": [SUGAR, EXTRAS],
    "smoothies": [SUGAR],
}


def seed_products(session: Session) -> None:
    """Create the starter products. Skipped if any product exists.

    Run after seed_categories and seed_modifiers. A category or group that is missing is left out.
    """
    if session.scalar(select(Product.id).limit(1)) is not None:
        print("Products skipped: some already exist.")
        return

    categories = {
        category.slug: category for category in session.scalars(select(Category))
    }
    groups = {group.name: group for group in session.scalars(select(ModifierGroup))}
    for slug, items in PRODUCTS.items():
        if slug not in categories:
            print(f"Products of {slug} skipped: the category does not exist.")
            continue
        for item in items:
            product = Product(
                category=categories[slug],
                name=item.name,
                sku=slugify(item.name),
                image_url=image_url(item.photo),
            )
            session.add(product)
            session.flush()  # Prices refer to the product and variant by id.
            _add_prices(session, product, None, item.usd, item.khr)
            if item.large:
                variant = ProductVariant(product=product, name="Large")
                session.add(variant)
                session.flush()
                _add_prices(session, product, variant, *item.large)
            for order, name in enumerate(MODIFIER_GROUPS.get(slug, [])):
                if name in groups:
                    session.add(
                        ProductModifierGroup(
                            product=product, group=groups[name], sort_order=order
                        )
                    )
    print("Products created.")


def image_url(photo: str) -> str:
    return f"https://images.unsplash.com/photo-{photo}?w=480&h=288&fit=crop&q=70"


def _add_prices(
    session: Session,
    product: Product,
    variant: ProductVariant | None,
    usd: str,
    khr: str,
) -> None:
    for currency, price in (("USD", usd), ("KHR", khr)):
        session.add(
            ProductPrice(
                product_id=product.id,
                variant_id=variant.id if variant else None,
                currency=currency,
                price=Decimal(price),
            )
        )
