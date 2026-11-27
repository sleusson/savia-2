import os
import tempfile
import unittest
from pathlib import Path

from deploy_v4 import ensure_stack_owned, pem_header, write_private


class PrivateCredentialTests(unittest.TestCase):
    def test_header_contains_the_supplied_device_material(self):
        rendered = pem_header(
            "example-ats.iot.us-east-1.amazonaws.com",
            "savia-v4-sensors",
            "ROOT CA",
            "DEVICE CERT",
            "PRIVATE KEY",
        )
        self.assertIn('#define AWS_DEVICE_ID "savia-v4-sensors"', rendered)
        self.assertIn("PRIVATE KEY", rendered)
        self.assertIn("DEVICE CERT", rendered)

    def test_private_writer_restricts_directory_and_file_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "private" / "device.key"
            write_private(path, "key", secure_parent=True)
            self.assertEqual(path.read_text(encoding="utf-8"), "key")
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
            self.assertEqual(os.stat(path.parent).st_mode & 0o777, 0o700)


class StackOwnershipTests(unittest.TestCase):
    def test_refuses_to_update_a_stack_without_its_ownership_tag(self):
        with self.assertRaises(RuntimeError):
            ensure_stack_owned([{
                "StackName": "savia-iot-v4",
                "StackStatus": "CREATE_COMPLETE",
                "Tags": [{"Key": "Owner", "Value": "other"}],
            }], "savia-iot-v4")

    def test_allows_an_owned_stack_and_a_new_stack_name(self):
        ensure_stack_owned([{
            "StackName": "savia-iot-v4",
            "StackStatus": "CREATE_COMPLETE",
            "Tags": [{"Key": "Project", "Value": "SaviaIoTV4"}],
        }], "savia-iot-v4")
        ensure_stack_owned([], "savia-iot-v4-new")


if __name__ == "__main__":
    unittest.main()
