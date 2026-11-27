#!/usr/bin/env python3
"""Configura credenciales temporales de AWS Academy sin mostrarlas en pantalla."""

import argparse
import configparser
import getpass
import io
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

FIELDS = ("aws_access_key_id", "aws_secret_access_key", "aws_session_token")


class ConfigurationError(Exception):
    pass


def validate_values(values):
    if any(not isinstance(values.get(key), str) or not values[key]
           or any(char.isspace() for char in values[key]) for key in FIELDS):
        raise ConfigurationError("Se requieren los tres valores completos, sin espacios ni saltos de linea.")
    if not re.fullmatch(r"[A-Z0-9]{16,32}", values["aws_access_key_id"]):
        raise ConfigurationError("Revisar aws_access_key_id: copiar solamente su valor desde AWS Details.")
    if len(values["aws_secret_access_key"]) < 20 or len(values["aws_session_token"]) < 20:
        raise ConfigurationError("La clave o el token estan incompletos. Copiar los valores completos de AWS Details.")


def clipboard_values(text):
    parser = configparser.RawConfigParser()
    try:
        parser.read_string(text)
        matches = [{key: parser.get(section, key, fallback="").strip() for key in FIELDS}
                   for section in parser.sections() if all(parser.has_option(section, key) for key in FIELDS)]
    except configparser.Error:
        # Los mensajes del parser pueden incluir las lineas con los secretos.
        raise ConfigurationError("Copiar el bloque AWS CLI completo, incluido [default] y las tres credenciales.") from None
    if len(matches) != 1:
        raise ConfigurationError("El portapapeles debe contener un solo bloque AWS CLI con las tres credenciales.")
    validate_values(matches[0])
    return matches[0]


def validate_aws(values, region):
    validate_values(values)
    environment = os.environ.copy()
    for name in ("AWS_PROFILE", "AWS_DEFAULT_PROFILE", "AWS_SECURITY_TOKEN"):
        environment.pop(name, None)
    environment.update({key.upper(): values[key] for key in FIELDS})
    result = subprocess.run(
        ["aws", "sts", "get-caller-identity", "--region", region, "--output", "json",
         "--no-cli-pager", "--no-cli-auto-prompt"],
        env=environment, capture_output=True, text=True, timeout=45,
    )
    if result.returncode:
        match = re.search(r"An error occurred \(([A-Za-z0-9]+)\)", result.stderr)
        code = f" ({match.group(1)})" if match else ""
        raise ConfigurationError("AWS no acepto las credenciales" + code +
                                 ". Iniciar Learner Lab y copiar un bloque vigente. No se guardaron cambios.")
    try:
        identity = json.loads(result.stdout)
    except ValueError:
        raise ConfigurationError("No se pudo comprobar la identidad de AWS. No se guardaron cambios.") from None
    if not identity.get("Account") or not identity.get("Arn"):
        raise ConfigurationError("AWS no confirmo una identidad. No se guardaron cambios.")


def updated_config(filename, section, values):
    parser = configparser.RawConfigParser()
    try:
        if filename.exists():
            parser.read_string(filename.read_text())
        if not parser.has_section(section):
            parser.add_section(section)
        for key, value in values.items():
            parser.set(section, key, value)
        output = io.StringIO()
        parser.write(output)
        return output.getvalue()
    except configparser.Error:
        raise ConfigurationError("Un archivo de configuracion AWS existente tiene formato invalido; no se modifico.") from None


def write_private(filename, content):
    filename.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", dir=filename.parent, delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        temporary.chmod(0o600)
        temporary.replace(filename)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def configure(values, *, profile="savia-lab", region="us-east-1", credentials_file=None, config_file=None):
    validate_aws(values, region)
    credentials_file = Path(credentials_file or os.getenv("AWS_SHARED_CREDENTIALS_FILE", "~/.aws/credentials")).expanduser()
    config_file = Path(config_file or os.getenv("AWS_CONFIG_FILE", "~/.aws/config")).expanduser()
    credentials = updated_config(credentials_file, profile, {key: values[key] for key in FIELDS})
    configuration = updated_config(config_file, "profile " + profile, {"region": region, "output": "json"})
    write_private(credentials_file, credentials)
    write_private(config_file, configuration)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clipboard", action="store_true", help="Leer el bloque AWS CLI del portapapeles de macOS")
    parser.add_argument("--profile", default="savia-lab")
    parser.add_argument("--region", default="us-east-1")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.profile) or args.profile == "default":
        parser.error("Usar un nombre de perfil distinto de default, por ejemplo savia-lab")
    try:
        if args.clipboard:
            if not os.isatty(0):
                raise ConfigurationError("Ejecutar este asistente desde tu Terminal para copiar las credenciales localmente.")
            print("Abre AWS Academy con Learner Lab iniciado: AWS Details > AWS CLI.")
            print("Copia el bloque completo: [default] y las tres credenciales.")
            input("Despues de copiarlo, vuelve aqui y presiona Enter. No pegues el bloque en Terminal: ")
            result = subprocess.run(["pbpaste"], capture_output=True, text=True, check=True, timeout=5)
            values = clipboard_values(result.stdout)
        else:
            if not os.isatty(0):
                raise ConfigurationError("Ejecutar este asistente desde tu Terminal o usar --clipboard en macOS.")
            print("Con Learner Lab iniciado, copia cada valor de AWS Details > AWS CLI.")
            print("Al pegar no se mostraran caracteres. Presiona Enter despues de cada valor.")
            values = {key: getpass.getpass(key + ": ").strip() for key in FIELDS}
        print("Validando las credenciales con AWS...", flush=True)
        configure(values, profile=args.profile, region=args.region)
    except ConfigurationError as error:
        parser.exit(1, f"Error: {error}\n")
    except (OSError, subprocess.SubprocessError):
        parser.exit(1, "Error: no se pudo completar la configuracion. Revisar AWS CLI, la conexion y los permisos locales.\n")
    except (KeyboardInterrupt, EOFError):
        parser.exit(1, "\nConfiguracion cancelada.\n")
    print(f"Perfil {args.profile} configurado y validado en {args.region}.")
    print("Ya puedes avisar en el chat para continuar el despliegue.")


if __name__ == "__main__":
    main()
