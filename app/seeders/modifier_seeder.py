from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Modifier, ModifierGroup

SUGAR = "Sugar level"
EXTRAS = "Extras"

# Group: name, USD and KHR price of each option.
OPTIONS = {
    SUGAR: [
        ("Normal sugar", "0", "0"),
        ("Less sugar", "0", "0"),
        ("No sugar", "0", "0"),
    ],
    EXTRAS: [
        ("Extra shot", "0.50", "2000"),
        ("Oat milk", "0.50", "2000"),
        ("Boba pearls", "0.50", "2000"),
    ],
}


def seed_modifiers(session: Session) -> None:
    """Create sugar levels and extras. Skipped if any modifier group exists."""
    if session.scalar(select(ModifierGroup.id).limit(1)) is not None:
        print("Modifiers skipped: some already exist.")
        return

    groups = [
        ModifierGroup(
            name=SUGAR, selection_type="single", is_required=True, min_selection=1
        ),
        ModifierGroup(name=EXTRAS, selection_type="multiple", max_selection=3),
    ]
    session.add_all(groups)
    for group in groups:
        for name, usd, khr in OPTIONS[group.name]:
            session.add(
                Modifier(
                    group=group,
                    name=name,
                    additional_price_usd=Decimal(usd),
                    additional_price_khr=Decimal(khr),
                )
            )
    print("Modifiers created.")
