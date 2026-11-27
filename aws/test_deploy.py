import argparse
import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from deploy import Deployment, DeploymentError, postgres_version


class DeploymentSafetyTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root_patch = patch("deploy.ROOT", Path(self.temp.name))
        self.root_patch.start()
        self.args = argparse.Namespace(profile="savia-lab", region="us-east-1", stack_name="savia-test", boot=None, seq=None)
        self.deployment = Deployment(self.args)

    def tearDown(self):
        self.root_patch.stop()
        self.temp.cleanup()

    def test_secrets_are_private_and_redacted_from_errors(self):
        self.deployment.state = {"db_password": "private-db-password", "device_token": "private-device-token"}
        self.deployment.save()
        self.assertEqual(self.deployment.filename.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.deployment.directory.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.deployment.redact("private-db-password private-device-token"), "[secreto] [secreto]")

    def test_invalid_credentials_do_not_create_files_or_resources(self):
        with patch.object(self.deployment, "aws", side_effect=DeploymentError("InvalidClientTokenId")) as aws:
            with self.assertRaisesRegex(DeploymentError, "InvalidClientTokenId"):
                self.deployment.preflight()
        self.assertEqual(aws.call_args.args, ("sts", "get-caller-identity"))
        self.assertFalse(self.deployment.directory.exists())

    def test_cannot_reuse_state_in_another_account_or_region(self):
        for state in ({"account": "other-account"}, {"region": "us-west-2"}):
            with self.subTest(state=state):
                self.deployment.state = state
                with patch.object(self.deployment, "aws", return_value={"Account": "lab-account"}):
                    with self.assertRaisesRegex(DeploymentError, "otra cuenta o region"):
                        self.deployment.preflight()

    def test_existing_unrelated_stack_is_never_changed(self):
        with patch.object(self.deployment, "stack", return_value={"StackId": "existing"}), \
             patch.object(self.deployment, "aws", return_value={"StackEvents": []}) as aws:
            with self.assertRaisesRegex(DeploymentError, "No se modifico"):
                self.deployment.create()
        self.assertTrue(all(call.args[1] in ("validate-template", "describe-stack-events") for call in aws.call_args_list))
        self.assertFalse(self.deployment.filename.exists())

    def test_interrupted_creation_resumes_only_with_its_own_request_token(self):
        self.deployment.state = {"request_token": "savia-owned-request"}
        def aws(*args, **kwargs):
            if args[1] == "describe-stack-events":
                return {"StackEvents": [{"ClientRequestToken": "savia-owned-request"}]}
            return {}
        with patch.object(self.deployment, "stack", return_value={"StackId": "owned-stack"}), \
             patch.object(self.deployment, "aws", side_effect=aws):
            self.deployment.create()
        self.assertEqual(json.loads(self.deployment.filename.read_text())["stack_id"], "owned-stack")

    def test_rollback_reports_first_failure_and_never_retries_creation(self):
        self.deployment.state = {"stack_id": "owned-stack"}
        events = [
            {"ResourceStatus": "CREATE_FAILED", "ResourceStatusReason": "later failure"},
            {"ResourceStatus": "CREATE_FAILED", "ResourceStatusReason": "RDS quota exceeded"},
        ]
        with patch.object(self.deployment, "stack", return_value={"StackId": "owned-stack", "StackStatus": "ROLLBACK_COMPLETE"}), \
             patch.object(self.deployment, "aws", return_value={"StackEvents": events}) as aws:
            with self.assertRaisesRegex(DeploymentError, "RDS quota exceeded"):
                self.deployment.ready()
        self.assertEqual(aws.call_count, 1)

    def test_updating_ssh_keeps_database_password_and_other_parameters(self):
        self.deployment.state = {"stack_id": "owned-stack", "admin_cidr": "181.50.10.20/32"}
        current = {"Parameters": [{"ParameterKey": key, "ParameterValue": value} for key, value in (
            ("AdminCidr", "181.50.10.20/32"), ("DBPassword", "****"), ("UbuntuAmiId", "ami-example")
        )]}
        with patch.object(self.deployment, "ready"), \
             patch.object(self.deployment, "stack", return_value=current), \
             patch.object(self.deployment, "public_cidr", return_value="181.50.10.21/32"), \
             patch.object(self.deployment, "aws") as aws:
            self.deployment.update_access()
        parameters = json.loads((self.deployment.directory / "access-parameters.json").read_text())
        self.assertEqual(parameters, [
            {"ParameterKey": "AdminCidr", "ParameterValue": "181.50.10.21/32"},
            {"ParameterKey": "DBPassword", "UsePreviousValue": True},
            {"ParameterKey": "UbuntuAmiId", "UsePreviousValue": True},
        ])
        self.assertIn("--use-previous-template", aws.call_args.args)
        self.assertEqual(self.deployment.state["admin_cidr"], "181.50.10.21/32")

    def test_environment_can_be_transferred_without_echoing_its_contents(self):
        self.deployment.state["outputs"] = {"WebIP": "192.0.2.1"}
        with patch.object(self.deployment, "run", return_value=subprocess.CompletedProcess([], 0)) as run:
            self.deployment.ssh("sudo install -m 600 /dev/stdin /etc/savia-iot.env", input="SAVIA_DEVICE_TOKEN=private\n")
        self.assertNotIn("private", " ".join(run.call_args.args[0]))
        self.assertEqual(run.call_args.kwargs["input"], "SAVIA_DEVICE_TOKEN=private\n")


class TemplateAccessTest(unittest.TestCase):
    def test_database_version_matches_the_ubuntu_backup_client(self):
        self.assertEqual(postgres_version([
            {"EngineVersion": "17.9"}, {"EngineVersion": "16.9"}, {"EngineVersion": "16.10"},
            {"EngineVersion": "16.99", "Status": "deprecated"},
        ]), "16.10")
        with self.assertRaisesRegex(DeploymentError, "No hay una version PostgreSQL 16"):
            postgres_version([{"EngineVersion": "17.9"}])

    def test_ssh_cannot_be_opened_to_a_network_or_invalid_ipv4(self):
        template = (Path(__file__).parent / "savia-iot.yaml").read_text()
        pattern = re.search(r"AllowedPattern: '([^']+)'", template).group(1)
        self.assertIsNotNone(re.fullmatch(pattern, "181.50.10.20/32"))
        for value in ("0.0.0.0/0", "181.50.10.0/24", "256.50.10.20/32", "::/0"):
            with self.subTest(cidr=value):
                self.assertIsNone(re.fullmatch(pattern, value))


if __name__ == "__main__":
    unittest.main()
