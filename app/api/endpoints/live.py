import asyncio
import uuid

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect, status
from fastapi.concurrency import run_in_threadpool

from app.core.database import SessionLocal
from app.core.live import Topic, Watcher, changes
from app.core.security import verify_token
from app.models.refresh_token import RefreshToken
from app.permissions.definitions import Permission

# How often an open connection is checked for a logout or a changed role.
RECHECK_SECONDS = 60
# At most one message per topic in this time, however much changes.
PAUSE_SECONDS = 1
DASHBOARD = {Permission.DASHBOARD_VIEW, Permission.ORDERS_VIEW}
POS = {Permission.ORDERS_CREATE, Permission.PRODUCTS_VIEW}

router = APIRouter(prefix="/ws")


def session_id(authorization: str) -> uuid.UUID | None:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer":
        return None
    try:
        return uuid.UUID(verify_token(token, "access")["sid"])
    except HTTPException:
        return None


def may_watch(session: uuid.UUID, required: set[Permission]) -> bool:
    # A short database session of its own: the WebSocket can stay open all day.
    with SessionLocal() as db:
        login = db.get(RefreshToken, session)
        return (
            login is not None
            and login.revoked_at is None
            and login.user.is_active
            and set(login.user.role.permissions) >= required
        )


@router.websocket("/dashboard")
async def dashboard(websocket: WebSocket) -> None:
    """Sends {"type": "orders_changed"} when the dashboard has to be loaded again.

    No figures are sent, only that they changed. The access token goes in the Authorization header.
    """
    await send_topics(websocket, DASHBOARD, {Topic.ORDERS})


@router.websocket("/pos")
async def pos(websocket: WebSocket) -> None:
    """Sends {"type": "menu_changed"} or {"type": "customers_changed"} to an open POS screen.

    The menu is everything that decides what can be sold and for how much: products, categories,
    variants, modifiers, prices and the shop's settings.
    """
    await send_topics(websocket, POS, {Topic.MENU, Topic.CUSTOMERS})


async def send_topics(
    websocket: WebSocket, required: set[Permission], topics: set[Topic]
) -> None:
    session = session_id(websocket.headers.get("authorization", ""))
    if session is None or not await run_in_threadpool(may_watch, session, required):
        await websocket.close(status.WS_1008_POLICY_VIOLATION)
        return
    await websocket.accept()

    with changes.watch(topics) as watcher:
        sender = asyncio.create_task(
            send_changes(websocket, session, required, watcher)
        )
        try:
            # Nothing is expected from the browser. This only notices that it left.
            while True:
                await websocket.receive_text()
        except (WebSocketDisconnect, KeyError):
            pass
        finally:
            sender.cancel()


async def send_changes(
    websocket: WebSocket,
    session: uuid.UUID,
    required: set[Permission],
    watcher: Watcher,
) -> None:
    try:
        while True:
            try:
                await asyncio.wait_for(watcher.wait(), RECHECK_SECONDS)
            except TimeoutError:
                pass
            if not await run_in_threadpool(may_watch, session, required):
                await websocket.close(status.WS_1008_POLICY_VIOLATION)
                return
            if topics := watcher.take():
                for topic in topics:
                    await websocket.send_json({"type": topic.value})
                await asyncio.sleep(PAUSE_SECONDS)
    except (WebSocketDisconnect, RuntimeError):
        return  # The browser left while this was being sent.
