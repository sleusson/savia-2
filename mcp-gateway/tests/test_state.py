import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from state import StateCache


class StateCacheTests(unittest.TestCase):
    def test_stores_latest_node_messages_and_only_true_alerts(self):
        cache = StateCache()
        self.assertTrue(cache.update("savia/v4/sensors/telemetry", {
            "temperature": 25.2, "humidity": 61.0, "fan": False,
        }, received_at=100))
        self.assertTrue(cache.update("savia/v4/vision/telemetry", {
            "classification": "healthy", "confidence": 0.94,
        }, received_at=101))
        self.assertFalse(cache.update("savia/v4/sensors/alerts", {"alert": False}))
        self.assertTrue(cache.update("savia/v4/sensors/alerts", {
            "alert": True, "code": "HUMIDITY",
        }, received_at=102))
        self.assertEqual(cache.node("sensors")["temperature"], 25.2)
        self.assertEqual(cache.node("vision")["classification"], "healthy")
        self.assertEqual(cache.alerts()[0]["message"]["code"], "HUMIDITY")

    def test_marks_unseen_node_unavailable_and_validates_alert_limit(self):
        cache = StateCache()
        self.assertEqual(cache.node("vision")["available"], False)
        with self.assertRaises(ValueError):
            cache.alerts(0)
        self.assertFalse(cache.update("other/topic", {}))


if __name__ == "__main__":
    unittest.main()
