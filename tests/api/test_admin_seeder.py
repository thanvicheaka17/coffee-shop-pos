from pydantic import SecretStr

from app.core.config import get_settings
from app.models import User
from app.seeders.admin_seeder import seed_admin


def test_admin_login_comes_from_settings(db, monkeypatch, login):
    settings = get_settings()
    monkeypatch.setattr(settings, "default_admin_email", "owner@example.com")
    monkeypatch.setattr(settings, "default_admin_password", SecretStr("first-password"))
    seed_admin(db)
    db.commit()
    assert login("owner@example.com", "first-password").status_code == 200

    # Seeding again never changes an existing account.
    monkeypatch.setattr(
        settings, "default_admin_password", SecretStr("second-password")
    )
    seed_admin(db)
    db.commit()
    assert login("owner@example.com", "first-password").status_code == 200
    assert login("owner@example.com", "second-password").status_code == 401

    # Also not when the default admin has another username by now.
    user = db.query(User).one()
    assert user.is_owner
    user.username = "renamed"
    user.email = None
    db.commit()
    seed_admin(db)
    db.commit()
    assert db.query(User).count() == 1


def test_admin_with_a_plain_username_has_no_email(db, monkeypatch, login):
    settings = get_settings()
    monkeypatch.setattr(settings, "default_admin_email", "owner")
    monkeypatch.setattr(settings, "default_admin_password", SecretStr("first-password"))
    seed_admin(db)
    db.commit()
    assert db.query(User).one().email is None
    assert login("owner", "first-password").status_code == 200
