#!/usr/bin/env python3
"""Despliegue de la guia AWS Academy: EC2 Ubuntu, RDS privado y servicios Savia."""

import argparse
import csv
import io
import ipaddress
import json
import os
import re
import secrets
import shlex
import subprocess
import tarfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
SERVER_FILES = ("app.py", "mqtt_bridge.py", "verify_deployment.py", "install.sh",
                "nginx.conf", "requirements.txt", "savia-iot.service", "savia-mqtt.service")


class DeploymentError(Exception):
    pass


def private_write(filename, content):
    filename.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    filename.parent.chmod(0o700)
    fd = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(content)
    filename.chmod(0o600)


def postgres_version(versions):
    available = [item["EngineVersion"] for item in versions
                 if re.fullmatch(r"16\.[0-9]+(?:\.[0-9]+)?", item["EngineVersion"])
                 and item.get("Status", "available") == "available"]
    if not available:
        raise DeploymentError("No hay una version PostgreSQL 16 disponible en esta region.")
    return max(available, key=lambda value: tuple(int(part) for part in value.split(".")))


class Deployment:
    def __init__(self, args):
        self.args = args
        self.directory = ROOT / ".aws-deploy" / args.stack_name
        self.filename = self.directory / "state.json"
        self.state = json.loads(self.filename.read_text()) if self.filename.exists() else {}

    def redact(self, value):
        for key in ("db_password", "device_token"):
            if self.state.get(key):
                value = value.replace(self.state[key], "[secreto]")
        return value

    def run(self, command, *, input=None, check=True, timeout=180):
        result = subprocess.run(command, input=input, capture_output=True, text=True, timeout=timeout)
        if check and result.returncode:
            raise DeploymentError(self.redact(result.stderr.strip() or result.stdout.strip() or "Comando fallido"))
        return result

    def aws(self, *command, check=True, timeout=180):
        result = self.run(["aws", *command, "--profile", self.args.profile, "--region", self.args.region,
                           "--output", "json", "--no-cli-pager", "--no-cli-auto-prompt"], check=check, timeout=timeout)
        if not check:
            return result
        return json.loads(result.stdout) if result.stdout.strip() else {}

    def save(self):
        private_write(self.filename, json.dumps(self.state, indent=2) + "\n")

    def public_cidr(self):
        with urlopen("https://checkip.amazonaws.com", timeout=15) as response:
            address = ipaddress.IPv4Address(response.read().decode().strip())
        if not address.is_global:
            raise DeploymentError("La IP administradora no es publica.")
        return f"{address}/32"

    def preflight(self):
        identity = self.aws("sts", "get-caller-identity")
        for key, value in (("account", identity["Account"]), ("region", self.args.region)):
            if self.state.get(key, value) != value:
                raise DeploymentError("El estado privado pertenece a otra cuenta o region. Usar otro --stack-name.")
        self.state.update(account=identity["Account"], region=self.args.region)
        print(f"Credenciales verificadas. Region: {self.args.region}.", flush=True)

    def stack(self):
        result = self.aws("cloudformation", "describe-stacks", "--stack-name", self.args.stack_name, check=False)
        if result.returncode:
            if "does not exist" in result.stderr and "ValidationError" in result.stderr:
                return None
            raise DeploymentError(self.redact(result.stderr.strip()))
        return json.loads(result.stdout)["Stacks"][0]

    def create(self):
        self.aws("cloudformation", "validate-template", "--template-body", f"file://{ROOT / 'aws/savia-iot.yaml'}")
        current = self.stack()
        if current:
            if self.state.get("stack_id") != current["StackId"]:
                events = self.aws("cloudformation", "describe-stack-events", "--stack-name", self.args.stack_name)["StackEvents"]
                if not self.state.get("request_token") or not any(
                    event.get("ClientRequestToken") == self.state["request_token"] for event in events
                ):
                    raise DeploymentError("Ya existe una pila con ese nombre que no fue creada por este estado local. No se modifico.")
                self.state["stack_id"] = current["StackId"]
                self.save()
            return
        if self.state.get("stack_id"):
            raise DeploymentError("La pila guardada ya no existe. Usar un nombre nuevo para otra instalacion.")
        self.aws("iam", "get-instance-profile", "--instance-profile-name", "LabInstanceProfile")
        images = self.aws("ec2", "describe-images", "--owners", "099720109477", "--filters",
                          "Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*",
                          "Name=state,Values=available", "Name=architecture,Values=x86_64")["Images"]
        if not images:
            raise DeploymentError("No se encontro la AMI oficial de Ubuntu 24.04 amd64 en esta region.")
        ami = max(images, key=lambda item: item["CreationDate"])["ImageId"]
        version = postgres_version(self.aws("rds", "describe-db-engine-versions", "--engine", "postgres")["DBEngineVersions"])
        self.state.setdefault("db_password", secrets.token_hex(18))
        self.state.setdefault("device_token", secrets.token_hex(32))
        self.state.setdefault("key_name", f"{self.args.stack_name}-{secrets.token_hex(4)}")
        self.state.update(ami=ami, postgres_version=version, admin_cidr=self.public_cidr())
        self.save()
        keyfile = self.directory / "ssh.pem"
        if not keyfile.exists():
            # No sobrescribir un par de claves existente si se perdio su clave privada.
            existing = self.aws("ec2", "describe-key-pairs", "--filters",
                                f"Name=key-name,Values={self.state['key_name']}")["KeyPairs"]
            if existing:
                raise DeploymentError("El par de claves existe pero falta ssh.pem. Recuperar el archivo privado antes de continuar.")
            key = self.aws("ec2", "create-key-pair", "--key-name", self.state["key_name"],
                           "--key-type", "rsa", "--key-format", "pem")
            private_write(keyfile, key["KeyMaterial"])
        parameters = {"UbuntuAmiId": ami, "KeyName": self.state["key_name"],
                      "AdminCidr": self.state["admin_cidr"], "DBPassword": self.state["db_password"],
                      "InstanceType": "t3.micro", "DBInstanceClass": "db.t3.micro", "PostgresVersion": version}
        parameter_file = self.directory / "parameters.json"
        private_write(parameter_file, json.dumps([{"ParameterKey": key, "ParameterValue": value}
                                                for key, value in parameters.items()]))
        # Un token estable permite recuperar una creacion si el cliente se interrumpe.
        self.state.setdefault("request_token", f"savia-{secrets.token_hex(16)}")
        self.save()
        result = self.aws("cloudformation", "create-stack", "--stack-name", self.args.stack_name,
                          "--template-body", f"file://{ROOT / 'aws/savia-iot.yaml'}",
                          "--parameters", f"file://{parameter_file}", "--timeout-in-minutes", "45",
                          "--client-request-token", self.state["request_token"],
                          "--tags", "Key=Project,Value=SaviaIoT")
        self.state["stack_id"] = result["StackId"]
        self.save()
        print("Creacion iniciada. EC2, RDS e IP elastica consumen presupuesto del laboratorio.", flush=True)

    def ready(self):
        deadline = time.monotonic() + 50 * 60
        last_status = None
        while time.monotonic() < deadline:
            current = self.stack()
            if not current:
                raise DeploymentError("No existe la pila. Ejecutar deploy primero.")
            if current["StackId"] != self.state.get("stack_id"):
                raise DeploymentError("La pila no coincide con el estado privado local.")
            status = current["StackStatus"]
            if status != last_status:
                print(f"CloudFormation: {status}", flush=True)
                last_status = status
            if status in ("CREATE_COMPLETE", "UPDATE_COMPLETE"):
                self.state["outputs"] = {item["OutputKey"]: item["OutputValue"] for item in current["Outputs"]}
                self.save()
                return
            if status not in ("CREATE_IN_PROGRESS", "UPDATE_IN_PROGRESS", "UPDATE_COMPLETE_CLEANUP_IN_PROGRESS"):
                events = self.aws("cloudformation", "describe-stack-events", "--stack-name", self.args.stack_name)["StackEvents"]
                failed = [event for event in reversed(events) if event["ResourceStatus"].endswith("FAILED")]
                reason = failed[0].get("ResourceStatusReason", status) if failed else status
                raise DeploymentError(f"La pila no esta disponible: {self.redact(reason)}")
            time.sleep(15)
        raise DeploymentError("Tiempo de espera agotado. Consultar Events y reanudar con deploy.")

    def ssh(self, command, *, input=None, check=True, timeout=180):
        return self.run(["ssh", *self.ssh_options(), f"ubuntu@{self.state['outputs']['WebIP']}", command],
                        input=input, check=check, timeout=timeout)

    def ssh_options(self):
        return ["-i", str(self.directory / "ssh.pem"), "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
                "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=accept-new",
                "-o", f"UserKnownHostsFile={self.directory / 'known_hosts'}"]

    def install(self):
        self.ready()
        instance = self.state["outputs"]["InstanceId"]
        print("Esperando comprobaciones EC2 y acceso SSH...", flush=True)
        self.aws("ec2", "wait", "instance-status-ok", "--instance-ids", instance, timeout=660)
        for _ in range(30):
            if self.ssh("true", check=False).returncode == 0:
                break
            time.sleep(5)
        else:
            raise DeploymentError("SSH no responde. Revisar AdminCidr y la red actual.")
        env = ("SAVIA_HOST=127.0.0.1\nSAVIA_PORT=8000\nSAVIA_DB_KIND=postgres\n"
               "SAVIA_DATA_DIR=/var/lib/savia-iot\n"
               f"SAVIA_DATABASE_URL=postgresql://saviaadmin:{self.state['db_password']}@"
               f"{self.state['outputs']['DatabaseHost']}:5432/saviaiot?sslmode=require\n"
               f"SAVIA_DEVICE_TOKEN={self.state['device_token']}\nSAVIA_MQTT_BROKER=test.mosquitto.org\n"
               "SAVIA_MQTT_TOPIC=uao/invernadero/477744536654042113/v2/telemetry\n")
        self.ssh("sudo install -o root -g root -m 600 /dev/stdin /etc/savia-iot.env", input=env)
        archive = self.directory / "server.tar.gz"
        with tarfile.open(archive, "w:gz") as bundle:
            for filename in SERVER_FILES:
                bundle.add(ROOT / "server" / filename, arcname=f"server/{filename}")
        remote_dir = f"/home/ubuntu/savia-install-{secrets.token_hex(6)}"
        self.ssh(f"mkdir -m 700 {remote_dir}")
        try:
            self.run(["scp", *self.ssh_options(), str(archive),
                      f"ubuntu@{self.state['outputs']['WebIP']}:{remote_dir}/server.tar.gz"])
            print("Instalando dependencias, systemd y Nginx en Ubuntu...", flush=True)
            self.ssh(f"tar -xzf {remote_dir}/server.tar.gz -C {remote_dir} && "
                     f"sudo bash {remote_dir}/server/install.sh", timeout=1800)
        finally:
            self.ssh(f"rm -rf -- {remote_dir}", check=False)
        print("Servicios instalados. Comprobando almacenamiento y acceso publico...", flush=True)

    def update_access(self):
        self.ready()
        cidr = self.public_cidr()
        current = self.stack()
        parameters = [{"ParameterKey": item["ParameterKey"], **(
            {"ParameterValue": cidr} if item["ParameterKey"] == "AdminCidr" else {"UsePreviousValue": True}
        )} for item in current["Parameters"]]
        if next(item["ParameterValue"] for item in current["Parameters"] if item["ParameterKey"] == "AdminCidr") != cidr:
            filename = self.directory / "access-parameters.json"
            private_write(filename, json.dumps(parameters))
            self.aws("cloudformation", "update-stack", "--stack-name", self.args.stack_name,
                     "--use-previous-template", "--parameters", f"file://{filename}")
            self.ready()
        self.state["admin_cidr"] = cidr
        self.save()
        print(f"SSH limitado a la IP administradora actual: {cidr}")

    def verify(self):
        self.ready()
        outputs = self.state["outputs"]
        instance = self.aws("ec2", "describe-instances", "--instance-ids", outputs["InstanceId"])["Reservations"][0]["Instances"][0]
        database = self.aws("rds", "describe-db-instances")["DBInstances"]
        database = next((db for db in database if db.get("Endpoint", {}).get("Address") == outputs["DatabaseHost"]), None)
        if (instance["State"]["Name"] != "running" or not database or
                database["DBInstanceStatus"] != "available" or database["PubliclyAccessible"]):
            raise DeploymentError("EC2/RDS no estan disponibles o RDS es publico.")
        resources = self.aws("cloudformation", "describe-stack-resources", "--stack-name", self.args.stack_name)["StackResources"]
        ids = {item["LogicalResourceId"]: item["PhysicalResourceId"] for item in resources}
        if ({group["GroupId"] for group in instance["SecurityGroups"]} != {ids["WebSecurityGroup"]}
                or {group["VpcSecurityGroupId"] for group in database["VpcSecurityGroups"]} != {ids["DatabaseSecurityGroup"]}
                or instance["VpcId"] != ids["VPC"]
                or database["DBSubnetGroup"]["VpcId"] != ids["VPC"]
                or {subnet["SubnetIdentifier"] for subnet in database["DBSubnetGroup"]["Subnets"]}
                   != {ids["PrivateSubnetA"], ids["PrivateSubnetB"]}):
            raise DeploymentError("La ubicacion o los grupos adjuntos de EC2/RDS no coinciden con la guia.")
        groups = self.aws("ec2", "describe-security-groups", "--group-ids", ids["WebSecurityGroup"], ids["DatabaseSecurityGroup"])["SecurityGroups"]
        by_id = {group["GroupId"]: group for group in groups}
        def rules(group_id):
            return {(rule.get("FromPort"), rule.get("ToPort"), rule["IpProtocol"],
                     tuple(sorted(item["CidrIp"] for item in rule.get("IpRanges", []))),
                     tuple(sorted(item["GroupId"] for item in rule.get("UserIdGroupPairs", []))),
                     bool(rule.get("Ipv6Ranges") or rule.get("PrefixListIds")))
                    for rule in by_id[group_id]["IpPermissions"]}
        if rules(ids["WebSecurityGroup"]) != {
            (80, 80, "tcp", ("0.0.0.0/0",), (), False),
            (22, 22, "tcp", (self.state["admin_cidr"],), (), False),
        } or rules(ids["DatabaseSecurityGroup"]) != {(5432, 5432, "tcp", (), (ids["WebSecurityGroup"],), False)}:
            raise DeploymentError("Las reglas de red no coinciden con la guia (80 publico, 22 /32, 5432 solo EC2).")
        base = f"http://{outputs['WebIP']}"
        with urlopen(base + "/health", timeout=20) as response:
            health = json.load(response)
        if health.get("status") != "ok" or health.get("database") != "postgres":
            raise DeploymentError("La salud publica no confirma PostgreSQL.")
        for route in ("/", "/api/readings", "/api/readings.csv"):
            with urlopen(base + route, timeout=20) as response:
                response.read()
        command = "sudo /opt/savia-iot/.venv/bin/python /opt/savia-iot/server/verify_deployment.py --env-file /etc/savia-iot.env"
        if self.args.boot:
            command += " --boot " + shlex.quote(self.args.boot) + " --seq " + str(self.args.seq)
        report = json.loads(self.ssh(command).stdout)
        report.update(region=self.args.region, stack_name=self.args.stack_name,
                      infrastructure="checked", rds_public=False, security_groups="checked", public_health=health)
        evidence = self.directory / "verification.json"
        private_write(evidence, json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print(f"Evidencia: {evidence}")

    def backup(self):
        self.ready()
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        directory = self.directory / "backups" / stamp
        with urlopen(f"http://{self.state['outputs']['WebIP']}/api/readings.csv", timeout=30) as response:
            content = response.read().decode("utf-8")
        reader = csv.DictReader(io.StringIO(content))
        if not reader.fieldnames or "boot" not in reader.fieldnames:
            raise DeploymentError("La descarga CSV no tiene el encabezado esperado.")
        count = len(list(reader))
        if not count:
            raise DeploymentError("El CSV no contiene lecturas; no se considera respaldo de una demostracion.")
        private_write(directory / "readings.csv", content)
        # El DSN viaja por el entorno del proceso, no como argumento de pg_dump.
        code = ("import os,subprocess; from verify_deployment import load_env; "
                "load_env('/etc/savia-iot.env'); os.environ['PGDATABASE']=os.environ['SAVIA_DATABASE_URL']; "
                "subprocess.run(['pg_dump','-Fc'],check=True)")
        command = "cd /opt/savia-iot/server && sudo /opt/savia-iot/.venv/bin/python -c " + shlex.quote(code)
        target = directory / "saviaiot.dump"
        with target.open("wb") as handle:
            target.chmod(0o600)
            result = subprocess.run(["ssh", *self.ssh_options(), f"ubuntu@{self.state['outputs']['WebIP']}", command],
                                    stdout=handle, stderr=subprocess.PIPE, timeout=300)
        if result.returncode or target.stat().st_size == 0:
            raise DeploymentError("No se completo el respaldo PostgreSQL.")
        print(f"Respaldo descargado: {directory} ({count} lecturas CSV). La pila se conserva.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("deploy", "install", "verify", "backup", "update-access"))
    parser.add_argument("--profile", default="savia-lab")
    parser.add_argument("--region", required=True)
    parser.add_argument("--stack-name", default="savia-iot")
    parser.add_argument("--boot", help="Identificador SESION visto en Wokwi; solo para verify")
    parser.add_argument("--seq", type=int)
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9-]{0,99}", args.stack_name):
        parser.error("stack-name debe iniciar con una letra y tener hasta 100 letras, numeros o guiones")
    if (args.boot is None) != (args.seq is None) or (args.boot is not None and args.action != "verify"):
        parser.error("Usar --boot y --seq juntos con verify")
    if args.boot is not None and (not re.fullmatch(r"[A-Za-z0-9]{1,64}", args.boot) or not 1 <= args.seq <= 2_147_483_647):
        parser.error("boot o seq invalido")
    deployment = Deployment(args)
    try:
        deployment.preflight()
        if args.action == "deploy":
            deployment.create()
            deployment.install()
            deployment.verify()
        else:
            if not deployment.state.get("stack_id"):
                raise DeploymentError("Falta estado de una pila creada por deploy. No se modifico AWS.")
            getattr(deployment, args.action.replace("-", "_"))()
    except (DeploymentError, OSError, ValueError, KeyError, URLError, subprocess.TimeoutExpired) as error:
        parser.exit(1, "Error: " + deployment.redact(str(error)) + "\n")


if __name__ == "__main__":
    main()
