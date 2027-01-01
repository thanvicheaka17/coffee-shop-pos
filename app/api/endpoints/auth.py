from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_current_session,
    get_current_user,
    get_refresh_token,
)
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.schemas.user_schemas import (
    CurrentUserResponse,
    LoginRequest,
    MessageResponse,
    TokenResponse,
)
from app.services.auth import AuthService

router = APIRouter(prefix="/auth", tags=["Authorization"])


@router.post("/login")
def login(
    request: LoginRequest, db: Annotated[Session, Depends(get_db)]
) -> TokenResponse:
    tokens = AuthService(db).login(request.username, request.password)
    return TokenResponse(message="Login successful", **tokens._asdict())


@router.post("/refresh")
def refresh(
    refresh_token: Annotated[str, Depends(get_refresh_token)],
    db: Annotated[Session, Depends(get_db)],
) -> TokenResponse:
    """Send the refresh token, not the access token, in the Authorization header."""
    tokens = AuthService(db).refresh(refresh_token)
    return TokenResponse(message="Token refreshed", **tokens._asdict())


@router.post("/logout")
def logout(
    session: Annotated[RefreshToken, Depends(get_current_session)],
    db: Annotated[Session, Depends(get_db)],
) -> MessageResponse:
    AuthService(db).logout(session)
    return MessageResponse(message="Logout successful")


@router.get("/me")
def me(user: Annotated[User, Depends(get_current_user)]) -> CurrentUserResponse:
    return CurrentUserResponse(
        id=user.id,
        username=user.username,
        name=user.name,
        email=user.email,
        role=user.role.slug,
        permissions=user.role.permissions,
    )
