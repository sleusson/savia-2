"""Local stdio MCP server backed by the AWS IoT Core MQTT telemetry topics."""

import json
import os
from pathlib import Path
from threading import Event

import paho.mqtt.client as mqtt
from mcp.server.fastmcp import FastMCP

from state import StateCache

CONFIG_PATH = Path(os.environ.get(
    "SAVIA_MCP_CONFIG",
    Path(__file__).resolve().parents[1] / ".aws-deploy" / "savia-iot-v4" / "mcp" / "connection.json",
))
state = StateCache()
connected = Event()
mcp = FastMCP("Savia IoT")


def load_config():
    if not CONFIG_PATH.is_file():
        raise FileNotFoundError(
            f"MCP connection configuration not found at {CONFIG_PATH}; run aws/deploy_v4.py first."
        )
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    required = ("endpoint", "root_ca", "certificate", "private_key", "client_id")
    missing = [key for key in required if not config.get(key)]
    if missing:
        raise ValueError(f"MCP configuration is missing: {', '.join(missing)}")
    for key in ("root_ca", "certificate", "private_key"):
        if not Path(config[key]).is_file():
            raise FileNotFoundError(f"MCP credential file not found: {config[key]}")
    return config


def create_mqtt_client(config):
    client = mqtt.Client(
        callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
        client_id=config["client_id"],
        protocol=mqtt.MQTTv311,
    )
    client.tls_set(
        ca_certs=config["root_ca"],
        certfile=config["certificate"],
        keyfile=config["private_key"],
    )

    def on_connect(client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            return
        for topic in (
            "savia/v4/+/telemetry",
            "savia/v4/+/alerts",
            "savia/v4/+/status",
        ):
            client.subscribe(topic, qos=1)
        connected.set()

    def on_message(client, userdata, message):
        try:
            payload = json.loads(message.payload)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return
        state.update(message.topic, payload)

    client.on_connect = on_connect
    client.on_message = on_message
    return client


@mcp.tool()
def get_environment() -> dict:
    """Return the latest temperature, humidity, and fan state from the sensor node."""
    data = state.node("sensors")
    if not data["available"]:
        return data
    return {
        "available": data.get("sensorValid") is True,
        "temperature": data.get("temperature"),
        "humidity": data.get("humidity"),
        "fan": data.get("fan"),
        "mode": data.get("mode"),
        "receivedAt": data.get("receivedAt"),
        "simulation": data.get("simulation", True),
    }


@mcp.tool()
def get_environment_prediction() -> dict:
    """Return the environmental model result, or explicitly report that it is not deployed."""
    data = state.node("sensors")
    if not data["available"]:
        return data
    return {
        "available": data.get("environmentPrediction") is not None,
        "prediction": data.get("environmentPrediction"),
        "modelStatus": data.get("modelStatus", "NOT_DEPLOYED"),
        "simulation": data.get("simulation", True),
    }


@mcp.tool()
def get_movement() -> dict:
    """Return the latest MPU6050 accelerometer and gyroscope sample."""
    data = state.node("sensors")
    if not data["available"]:
        return data
    return {
        "available": data.get("mpuAvailable") is True and data.get("acceleration") is not None,
        "acceleration": data.get("acceleration"),
        "gyroscope": data.get("gyroscope"),
        "simulation": data.get("simulation", True),
    }


@mcp.tool()
def get_movement_prediction() -> dict:
    """Return the movement model result, or explicitly report that it is not deployed."""
    data = state.node("sensors")
    if not data["available"]:
        return data
    return {
        "available": data.get("movementPrediction") is not None,
        "prediction": data.get("movementPrediction"),
        "modelStatus": data.get("modelStatus", "NOT_DEPLOYED"),
        "simulation": data.get("simulation", True),
    }


@mcp.tool()
def get_plant_health() -> dict:
    """Return the latest edge vision classification, if a trained model is installed."""
    data = state.node("vision")
    if not data["available"]:
        return data
    return {
        "available": data.get("classification") is not None,
        "classification": data.get("classification"),
        "confidence": data.get("confidence"),
        "modelVersion": data.get("modelVersion"),
        "modelStatus": data.get("modelStatus", "NOT_DEPLOYED"),
        "simulation": data.get("simulation", True),
    }


@mcp.tool()
def get_alerts(limit: int = 20) -> dict:
    """Return recent rule-based or model-generated alerts; limit must be 1..50."""
    return {"alerts": state.alerts(limit)}


def main():
    config = load_config()
    client = create_mqtt_client(config)
    client.connect(config["endpoint"], 8883, keepalive=60)
    client.loop_start()
    try:
        mcp.run(transport="stdio")
    finally:
        client.disconnect()
        client.loop_stop()


if __name__ == "__main__":
    main()
