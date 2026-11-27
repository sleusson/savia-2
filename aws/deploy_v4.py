#!/usr/bin/env python3
"""Deploy the Savia IoT 4.0 serverless stack and provision private device certificates."""

import argparse
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "aws" / "v4-serverless.yaml"
PRIVATE_DIR = ROOT / ".aws-deploy" / "savia-iot-v4"
ROOT_CA_URL = "https://www.amazontrust.com/repository/AmazonRootCA1.pem"
DEVICES = {
    "sensors": ("savia-v4-sensors", "savia-v4-sensors"),
    "vision": ("savia-v4-vision", "savia-v4-vision"),
    "mcp": ("savia-v4-mcp", "savia-v4-mcp"),
}


def aws(profile, region, *arguments):
    command = ["aws", *arguments, "--profile", profile, "--region", region]
    return subprocess.run(command, check=True, text=True, capture_output=True)


def write_private(path, content, secure_parent=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    if secure_parent:
        os.chmod(path.parent, 0o700)
    path.write_text(content, encoding="utf-8")
    os.chmod(path, 0o600)


def pem_header(endpoint, device_id, root_ca, certificate, private_key):
    return (
        "#pragma once\n"
        f'#define AWS_IOT_ENDPOINT "{endpoint}"\n'
        f'#define AWS_DEVICE_ID "{device_id}"\n'
        f"static const char AWS_ROOT_CA[] = R\"PEM({root_ca.strip()})PEM\";\n"
        f"static const char AWS_DEVICE_CERT[] = R\"PEM({certificate.strip()})PEM\";\n"
        f"static const char AWS_PRIVATE_KEY[] = R\"PEM({private_key.strip()})PEM\";\n"
    )


def download_root_ca(path):
    if path.exists():
        return path.read_text(encoding="utf-8")
    with urllib.request.urlopen(ROOT_CA_URL, timeout=20) as response:
        pem = response.read().decode("ascii")
    if "-----BEGIN CERTIFICATE-----" not in pem or "-----END CERTIFICATE-----" not in pem:
        raise RuntimeError("Downloaded Amazon Root CA 1 is not a PEM certificate.")
    write_private(path, pem, secure_parent=True)
    return pem


def load_stack_outputs(profile, region, stack_name):
    result = aws(profile, region, "cloudformation", "describe-stacks",
                 "--stack-name", stack_name, "--output", "json")
    stacks = json.loads(result.stdout).get("Stacks", [])
    if not stacks:
        raise RuntimeError(f"CloudFormation stack {stack_name!r} was not found after deployment.")
    return {entry["OutputKey"]: entry["OutputValue"] for entry in stacks[0].get("Outputs", [])}


def ensure_stack_owned(stack_summaries, stack_name):
    existing = next(
        (stack for stack in stack_summaries
         if stack.get("StackName") == stack_name and stack.get("StackStatus") != "DELETE_COMPLETE"),
        None,
    )
    if existing is None:
        return
    tags = existing.get("Tags", [])
    if not any(tag.get("Key") == "Project" and tag.get("Value") == "SaviaIoTV4" for tag in tags):
        raise RuntimeError(
            f"CloudFormation stack {stack_name!r} already exists and is not tagged as SaviaIoTV4; "
            "choose another --stack-name."
        )


def provision_device(profile, region, endpoint, root_ca, label, thing_name, policy_name):
    device_dir = PRIVATE_DIR / label
    device_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(device_dir, 0o700)
    metadata_file = device_dir / "certificate.json"
    certificate_file = device_dir / "device-certificate.pem.crt"
    private_key_file = device_dir / "private.pem.key"

    if metadata_file.exists() and certificate_file.exists() and private_key_file.exists():
        metadata = json.loads(metadata_file.read_text(encoding="utf-8"))
        certificate = certificate_file.read_text(encoding="utf-8")
        private_key = private_key_file.read_text(encoding="utf-8")
    else:
        result = aws(profile, region, "iot", "create-keys-and-certificate",
                     "--set-as-active", "--output", "json")
        created = json.loads(result.stdout)
        metadata = {
            "certificateArn": created["certificateArn"],
            "certificateId": created["certificateId"],
        }
        certificate = created["certificatePem"]
        private_key = created["keyPair"]["PrivateKey"]
        write_private(certificate_file, certificate, secure_parent=True)
        write_private(private_key_file, private_key, secure_parent=True)
        write_private(metadata_file, json.dumps(metadata, indent=2) + "\n", secure_parent=True)

    aws(profile, region, "iot", "attach-thing-principal",
        "--thing-name", thing_name, "--principal", metadata["certificateArn"],
        "--principal-type", "EXCLUSIVE_THING")
    aws(profile, region, "iot", "attach-policy",
        "--policy-name", policy_name, "--target", metadata["certificateArn"])
    project_dir = ROOT / "wokwi" / f"v4-{label}"
    if label in ("sensors", "vision"):
        write_private(project_dir / "credentials.h",
                      pem_header(endpoint, thing_name, root_ca, certificate, private_key))
    return device_dir


def deploy(profile, region, stack_name):
    aws(profile, region, "sts", "get-caller-identity", "--output", "json")
    root_ca = download_root_ca(PRIVATE_DIR / "AmazonRootCA1.pem")
    stacks_result = aws(profile, region, "cloudformation", "list-stacks", "--output", "json")
    summaries = json.loads(stacks_result.stdout).get("StackSummaries", [])
    if any(stack.get("StackName") == stack_name and stack.get("StackStatus") != "DELETE_COMPLETE"
           for stack in summaries):
        detail_result = aws(profile, region, "cloudformation", "describe-stacks",
                            "--stack-name", stack_name, "--output", "json")
        existing_stacks = json.loads(detail_result.stdout).get("Stacks", [])
    else:
        existing_stacks = []
    ensure_stack_owned(existing_stacks, stack_name)
    aws(profile, region, "cloudformation", "deploy",
        "--template-file", str(TEMPLATE),
        "--stack-name", stack_name,
        "--capabilities", "CAPABILITY_IAM",
        "--tags", "Project=SaviaIoTV4",
        "--no-fail-on-empty-changeset")
    outputs = load_stack_outputs(profile, region, stack_name)
    endpoint_result = aws(profile, region, "iot", "describe-endpoint",
                          "--endpoint-type", "iot:Data-ATS", "--output", "json")
    endpoint = json.loads(endpoint_result.stdout)["endpointAddress"]
    for label, (thing_name, policy_name) in DEVICES.items():
        provision_device(profile, region, endpoint, root_ca, label, thing_name, policy_name)

    mcp_config = {
        "endpoint": endpoint,
        "root_ca": str(PRIVATE_DIR / "AmazonRootCA1.pem"),
        "certificate": str(PRIVATE_DIR / "mcp" / "device-certificate.pem.crt"),
        "private_key": str(PRIVATE_DIR / "mcp" / "private.pem.key"),
        "client_id": "savia-v4-mcp",
    }
    write_private(PRIVATE_DIR / "mcp" / "connection.json",
                  json.dumps(mcp_config, indent=2) + "\n", secure_parent=True)

    print(f"Stack: {stack_name} ({region})")
    print(f"Query API: {outputs.get('QueryUrl', 'not returned')}")
    print(f"Telegram secret: {outputs.get('TelegramSecretArn', 'not returned')}")
    print(f"Private device credentials: {PRIVATE_DIR}")
    print("Certificates and private keys were written with owner-only permissions.")
    print("Set the Telegram secret value in Secrets Manager to enable notifications.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", default="savia-lab")
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--stack-name", default="savia-iot-v4")
    args = parser.parse_args()
    try:
        deploy(args.profile, args.region, args.stack_name)
    except subprocess.CalledProcessError as error:
        message = error.stderr.strip() or error.stdout.strip() or "AWS command failed."
        print(f"AWS deployment failed: {message}", file=sys.stderr)
        return 1
    except (OSError, KeyError, ValueError, RuntimeError) as error:
        print(f"Deployment failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
