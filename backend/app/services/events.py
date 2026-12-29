import asyncio
import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.models import ActivityLog, User


class EventBus:
    """In-process pub/sub for real-time Server-Sent Events across active sessions."""

    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[str]] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=100)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subscribers.discard(q)

    def publish(self, event_type: str, payload: dict[str, Any]) -> None:
        data = json.dumps(
            {
                "type": event_type,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                **payload,
            }
        )
        for q in list(self._subscribers):
            if self._loop and self._loop.is_running():
                self._loop.call_soon_threadsafe(self._put_nowait, q, data)
            else:
                self._put_nowait(q, data)

    @staticmethod
    def _put_nowait(q: asyncio.Queue[str], data: str) -> None:
        try:
            q.put_nowait(data)
        except asyncio.QueueFull:
            pass


event_bus = EventBus()


def record_activity(
    db: Session,
    organization_id: int,
    user: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None,
    summary: str,
) -> None:
    log = ActivityLog(
        organization_id=organization_id,
        user_id=user.id if user else None,
        user_name=user.full_name if user else "System",
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary,
    )
    db.add(log)
    db.commit()
    event_bus.publish(
        "data_changed",
        {
            "organization_id": organization_id,
            "entity": entity_type,
            "action": action,
            "entity_id": entity_id,
            "summary": summary,
        },
    )
