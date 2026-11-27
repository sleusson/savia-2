"""Thread-safe cache of the latest simulated node messages."""

from collections import deque
from threading import Lock
from time import time


class StateCache:
    def __init__(self):
        self._lock = Lock()
        self._nodes = {}
        self._alerts = deque(maxlen=50)

    def update(self, topic, message, received_at=None):
        if not isinstance(message, dict):
            return False
        parts = topic.split("/")
        if len(parts) != 4 or parts[:2] != ["savia", "v4"]:
            return False
        node, kind = parts[2], parts[3]
        if node not in ("sensors", "vision"):
            return False
        at = received_at if received_at is not None else time()
        with self._lock:
            if kind == "telemetry":
                self._nodes[node] = {"message": dict(message), "received_at": at}
            elif kind == "alerts" and message.get("alert") is True:
                self._alerts.appendleft({"node": node, "message": dict(message), "received_at": at})
            elif kind == "status":
                previous = self._nodes.get(node, {"message": {}, "received_at": at})
                current = dict(previous["message"])
                current["online"] = message.get("online") is True
                self._nodes[node] = {"message": current, "received_at": at}
            else:
                return False
        return True

    def node(self, name):
        with self._lock:
            value = self._nodes.get(name)
            if value is None:
                return {"available": False, "reason": "No telemetry received yet"}
            message = dict(value["message"])
            message["receivedAt"] = value["received_at"]
            return {"available": True, **message}

    def alerts(self, limit=20):
        if type(limit) is not int or not 1 <= limit <= 50:
            raise ValueError("limit must be an integer from 1 to 50")
        with self._lock:
            return list(self._alerts)[:limit]
