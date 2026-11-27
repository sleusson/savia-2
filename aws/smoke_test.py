#!/usr/bin/env python3
"""Prueba sintetica MQTT -> puente -> PostgreSQL -> API/Nginx/CSV en Docker."""

import csv
import io
import json
import os
import secrets
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    env = os.environ.copy()
    env.update(SAVIA_TEST_DB_PASSWORD=secrets.token_hex(18), SAVIA_TEST_DEVICE_TOKEN=secrets.token_hex(32))
    project = "savia-guide-" + secrets.token_hex(4)
    compose = ["docker", "compose", "--project-name", project, "-f", str(ROOT / "aws/compose.test.yaml")]
    base = "http://127.0.0.1:" + env.get("SAVIA_TEST_HTTP_PORT", "18080")

    def run(*command, check=True):
        result = subprocess.run([*compose, *command], env=env, capture_output=True, text=True)
        if check and result.returncode:
            raise RuntimeError(result.stderr)
        return result.stdout

    def fetch(route):
        with urlopen(base + route, timeout=5) as response:
            return response.read()

    def wait_for(predicate, label):
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            try:
                if predicate():
                    return
            except (OSError, ValueError, URLError):
                pass
            time.sleep(1)
        raise RuntimeError("Tiempo agotado: " + label)

    def publish(sample):
        run("exec", "-T", "mqtt", "mosquitto_pub", "-h", "127.0.0.1", "-t", "savia/test/telemetry",
            "-m", json.dumps(sample))

    def readings():
        return json.loads(fetch("/api/readings"))["readings"]

    try:
        print("Construyendo Ubuntu y arrancando PostgreSQL, MQTT, puente y Nginx...", flush=True)
        run("up", "-d", "--build", "--wait", "--wait-timeout", "120")
        wait_for(lambda: json.loads(fetch("/health")).get("database") == "postgres", "salud PostgreSQL")
        wait_for(lambda: "Suscrito al canal" in run("logs", "bridge"), "suscripcion MQTT")
        # El puente debe sobrevivir a un primer intento fallido y reconectarse
        # en el mismo proceso cuando el broker vuelva a estar disponible.
        subscriptions = run("logs", "bridge").count("Suscrito al canal")
        run("stop", "mqtt")
        run("restart", "bridge")
        wait_for(lambda: "Broker MQTT no disponible" in run("logs", "bridge"), "primer intento MQTT fallido")
        bridge_id = run("ps", "-q", "bridge").strip()
        def started_at():
            return subprocess.run(["docker", "inspect", "--format", "{{.State.StartedAt}}", bridge_id],
                                  capture_output=True, text=True, check=True).stdout.strip()
        started = started_at()
        run("start", "mqtt")
        wait_for(lambda: run("logs", "bridge").count("Suscrito al canal") > subscriptions, "recuperacion MQTT")
        if started_at() != started:
            raise RuntimeError("El puente se reinicio en lugar de recuperar la conexion MQTT")
        boot = "TEST" + secrets.token_hex(4)
        sample = {"v": 2, "boot": boot, "seq": 1, "ts": int(time.time() * 1000),
                  "temperature": 31.2, "humidity": 64.5, "mode": "AUTO", "fan": True,
                  "alarm": "NORMAL", "reason": "prueba_sintetica"}
        request = Request(base + "/api/telemetry", data=json.dumps(sample).encode(),
                          headers={"Content-Type": "application/json"}, method="POST")
        try:
            urlopen(request, timeout=5).close()
            raise RuntimeError("La API permitio escritura sin token")
        except HTTPError as error:
            if error.code != 401:
                raise
            error.close()
        publish(sample)
        wait_for(lambda: len(readings()) == 1, "lectura MQTT en PostgreSQL")
        publish(sample)
        wait_for(lambda: "duplicada=True" in run("logs", "bridge"), "deduplicacion")
        publish({**sample, "seq": 2, "temperature": None})
        wait_for(lambda: "400" in run("logs", "bridge"), "rechazo de lectura invalida")
        data = readings()
        if len(data) != 1 or data[0]["boot"] != boot or data[0]["temperature"] != 31.2:
            raise RuntimeError("API: datos inesperados")
        exported = list(csv.DictReader(io.StringIO(fetch("/api/readings.csv").decode())))
        on_disk = list(csv.DictReader(io.StringIO(run("exec", "-T", "app", "cat", "/data/readings.csv"))))
        query = "SELECT boot,seq,temperature,humidity,mode,fan FROM readings;"
        database = run("exec", "-T", "postgres", "psql", "-U", "saviaadmin", "-d", "saviaiot", "-At", "-c", query).strip()
        if exported != on_disk or len(exported) != 1 or database != f"{boot}|1|31.2|64.5|AUTO|t":
            raise RuntimeError("PostgreSQL, CSV descargado y CSV local no coinciden")
        code = ("import sys,json; sys.path.insert(0,'/work/server'); "
                "from verify_deployment import check; "
                f"print(json.dumps(check({boot!r},1,check_services=False,require_tls=False)))")
        verification = json.loads(run("exec", "-T", "app", "python3", "-c", code))
        if verification.get("status") != "ok" or verification["reading"]["boot"] != boot:
            raise RuntimeError("El verificador no confirma la misma lectura")
        # Recrear tambien quienes comparten la red de app; Docker cambia ese namespace.
        # PostgreSQL permanece y /data se pierde, obligando a reconstruir el CSV.
        run("up", "-d", "--force-recreate", "--no-deps", "--wait", "--wait-timeout", "120", "app", "bridge", "nginx")
        wait_for(lambda: len(readings()) == 1, "persistencia tras reinicio")
        regenerated = run("exec", "-T", "app", "cat", "/data/readings.csv")
        if list(csv.DictReader(io.StringIO(regenerated))) != exported:
            raise RuntimeError("El CSV no se reconstruyo desde PostgreSQL")
        report = {"status": "ok", "source": "synthetic", "boot": boot, "seq": 1,
                  "temperature": 31.2, "humidity": 64.5, "database": "postgres",
                  "checks": ["nginx", "mqtt_bridge", "mqtt_startup_recovery", "postgres", "api", "csv_file", "csv_download",
                             "authentication", "deduplication", "invalid_reading", "deployment_verifier", "restart_persistence"],
                  "aws_deployment": "not tested", "wokwi": "not tested"}
        print(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        run("down", "--volumes", "--remove-orphans", check=False)


if __name__ == "__main__":
    main()
