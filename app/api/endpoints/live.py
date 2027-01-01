import asyncio
import uuid

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect, status
from fastapi.concurrency import run_in_threadpool

from app.core.database import SessionLocal
from app.core.live import order_changes
from app.core.security import verify_token
from app.models.refresh_token import RefreshToken
from app.permissions.definitions import Permission

# How often an open connection is checked for a logout or a changed role.
RECHECK_SECONDS = 60
# At most one message in this time, however many orders come in.
PAUSE_SECONDS = 1
REQUIRED = {Permission.DASHBOARD_VIEW, Permission.ORDERS_VIEW}

router = APIRouter(prefix="/ws")


def session_id(authorization: str) -> uuid.UUID | None:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer":
        return None
    try:
        return uuid.UUID(verify_token(token, "access")["sid"])
    except HTTPException:
        return None


def may_watch(session: uuid.UUID) -> bool:
    # A short database session of its own: the WebSocket can stay open all day.
    with SessionLocal() as db:
        login = db.get(RefreshToken, session)
        return (
            login is not None
            and login.revoked_at is None
            and login.user.is_active
            and set(login.user.role.permissions) >= REQUIRED
        )


@router.websocket("/dashboard")
async def dashboard(websocket: WebSocket) -> None:
    """Sends {"type": "orders_changed"} when the dashboard has to be loaded again.

    No figures are sent, only that they changed. The access token goes in the Authorization header.
    """
    session = session_id(websocket.headers.get("authorization", ""))
    if session is None or not await run_in_threadpool(may_watch, session):
        await websocket.close(status.WS_1008_POLICY_VIOLATION)
        return
    await websocket.accept()

    with order_changes.watch() as changed:
        sender = asyncio.create_task(send_changes(websocket, session, changed))
        try:
            # Nothing is expected from the browser. This only notices that it left.
            while True:
                await websocket.receive_text()
        except (WebSocketDisconnect, KeyError):
            pass
        finally:
            sender.cancel()


async def send_changes(
    websocket: WebSocket, session: uuid.UUID, changed: asyncio.Event
) -> None:
    try:
        while True:
            try:
                await asyncio.wait_for(changed.wait(), RECHECK_SECONDS)
            except TimeoutError:
                pass
            if not await run_in_threadpool(may_watch, session):
                await websocket.close(status.WS_1008_POLICY_VIOLATION)
                return
            if changed.is_set():
                changed.clear()
                await websocket.send_json({"type": "orders_changed"})
                await asyncio.sleep(PAUSE_SECONDS)
    except (WebSocketDisconnect, RuntimeError):
        return  # The browser left while this was being sent.
