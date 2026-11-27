"""Comprueba el recorrido de la guia sin insertar lecturas ni revelar secretos."""

import argparse
import csv
import io
import json
import os
import re
import subprocess
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen


def load_env(filename):
    for line in Path(filename).read_text().splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            os.environ[key] = value


def fetch(base, route):
    with urlopen(base.rstrip("/") + route, timeout=15) as response:
        return response.read()


def same_reading(row, stored):
    """Normaliza tipos de PostgreSQL, JSON y CSV antes de comparar valores."""
    fan_values = ("true", "1") if stored["fan"] else ("false", "0")
    return (row["boot"] == stored["boot"] and int(row["seq"]) == stored["seq"]
            and float(row["temperature"]) == stored["temperature"]
            and float(row["humidity"]) == stored["humidity"]
            and row["mode"] == stored["mode"]
            and str(row["fan"]).lower() in fan_values)


def check(boot=None, seq=None, *, check_services=True, require_tls=True,
          public_base="http://127.0.0.1"):
    # Importar despues de cargar el entorno: app toma sus ajustes al importarse.
    import app

    report = {"checked_at": datetime.now(timezone.utc).isoformat(), "database": app.DB_KIND}
    if app.DB_KIND != "postgres":
        raise ValueError("La guia AWS requiere PostgreSQL")
    if check_services:
        for service in ("savia-iot", "savia-mqtt", "nginx"):
            result = subprocess.run(["systemctl", "is-active", service], capture_output=True, text=True)
            if result.returncode or result.stdout.strip() != "active":
                raise ValueError(f"Servicio inactivo: {service}")
        report["services"] = "active"
    for name, base in (("application", "http://127.0.0.1:8000"), ("nginx", public_base)):
        health = json.loads(fetch(base, "/health"))
        if health.get("status") != "ok" or health.get("database") != "postgres":
            raise ValueError(f"Salud incorrecta: {name}")
        report[name] = health
    with closing(app.connection()) as db:
        tls = db.execute("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()").fetchone()
        report["postgres_tls"] = bool(tls and tls[0])
        if require_tls and not report["postgres_tls"]:
            raise ValueError("La conexion PostgreSQL no usa TLS")
        database_ids = {(row[0], row[1]) for row in db.execute("SELECT boot, seq FROM readings").fetchall()}
        stored = None
        if boot is not None:
            result = db.execute("SELECT " + ",".join(app.FIELDS) +
                                " FROM readings WHERE boot=%s AND seq=%s", (boot, seq)).fetchone()
            if result is None:
                raise ValueError("La lectura indicada no existe en PostgreSQL")
            stored = dict(zip(app.FIELDS, result))
    with (app.DATA_DIR / "readings.csv").open(newline="") as handle:
        disk_csv = list(csv.DictReader(handle))
    exported = list(csv.DictReader(io.StringIO(fetch(public_base, "/api/readings.csv").decode())))
    report["csv_rows"] = len(disk_csv)
    # Se comparan identificadores, no el orden: pueden llegar nuevas lecturas durante el chequeo.
    disk_ids = {(row["boot"], int(row["seq"])) for row in disk_csv}
    exported_ids = {(row["boot"], int(row["seq"])) for row in exported}
    if not database_ids.issubset(disk_ids) or not disk_ids.issubset(exported_ids):
        raise ValueError("El CSV local o su descarga no coincide con PostgreSQL; repetir si habia escrituras en curso")
    if stored is not None:
        api = json.loads(fetch(public_base, "/api/readings?limit=1000"))["readings"]
        for name, data in (("API", api), ("CSV local", disk_csv), ("CSV descargado", exported)):
            if not any(same_reading(row, stored) for row in data):
                raise ValueError(f"La misma lectura no aparece en {name}")
        report["reading"] = {key: stored[key] for key in ("boot", "seq", "temperature", "humidity", "mode", "fan")}
        if check_services:
            journal = subprocess.run(["journalctl", "-u", "savia-mqtt", "--no-pager", "-o", "cat"],
                                     check=True, capture_output=True, text=True).stdout
            marker = f"Lectura {boot}/{seq} guardada"
            if marker not in journal:
                raise ValueError("No hay confirmacion de esa lectura en el registro de savia-mqtt")
            report["mqtt_receipt"] = True
        report["wokwi_serial"] = "pendiente de comparar manualmente con el monitor serial"
    else:
        report["wokwi_reading"] = "pendiente: indicar --boot y --seq del monitor serial"
    report["status"] = "ok"
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file")
    parser.add_argument("--boot")
    parser.add_argument("--seq", type=int)
    args = parser.parse_args()
    if (args.boot is None) != (args.seq is None):
        parser.error("Indicar --boot y --seq juntos")
    if args.boot is not None and not re.fullmatch(r"[A-Za-z0-9]{1,64}", args.boot):
        parser.error("boot invalido")
    if args.seq is not None and not 1 <= args.seq <= 2_147_483_647:
        parser.error("seq invalido")
    if args.env_file:
        load_env(args.env_file)
    try:
        print(json.dumps(check(args.boot, args.seq), ensure_ascii=False, indent=2))
    except ValueError as error:
        raise SystemExit(f"Verificacion fallida: {error}")
    except Exception:
        # Las excepciones del driver pueden contener informacion de la conexion privada.
        raise SystemExit("Verificacion fallida. Revisar servicios, TLS, PostgreSQL, API, CSV y el registro MQTT.")


if __name__ == "__main__":
    main()
