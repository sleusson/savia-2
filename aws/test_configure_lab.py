import configparser
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from configure_lab import ConfigurationError, clipboard_values, configure

VALUES = {"aws_access_key_id": "ASIA" + "A" * 16,
          "aws_secret_access_key": "B" * 40,
          "aws_session_token": "C" * 100}


class ConfigureLabTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.credentials = Path(self.temp.name) / "credentials"
        self.config = Path(self.temp.name) / "config"
        self.credentials.write_text("[default]\naws_access_key_id = previous-key\naws_secret_access_key = previous-secret\n")
        self.config.write_text("[default]\nregion = us-west-2\n")

    def tearDown(self):
        self.temp.cleanup()

    def configure(self):
        configure(VALUES, credentials_file=self.credentials, config_file=self.config)

    def test_valid_credentials_preserve_default_profile_and_use_private_files(self):
        response = subprocess.CompletedProcess([], 0, stdout=json.dumps({"Account": "test-account", "Arn": "test-arn"}))
        with patch("configure_lab.subprocess.run", return_value=response) as run:
            self.configure()
        parser = configparser.RawConfigParser()
        parser.read(self.credentials)
        self.assertEqual(parser["default"]["aws_access_key_id"], "previous-key")
        self.assertEqual(dict(parser["savia-lab"]), VALUES)
        parser.read(self.config)
        self.assertEqual(parser["profile savia-lab"]["region"], "us-east-1")
        self.assertEqual(self.credentials.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
        self.assertFalse(any(value in " ".join(run.call_args.args[0]) for value in VALUES.values()))
        self.assertEqual(run.call_args.kwargs["env"]["AWS_SESSION_TOKEN"], VALUES["aws_session_token"])

    def test_rejected_credentials_do_not_change_existing_files_or_expose_secrets(self):
        before = (self.credentials.read_bytes(), self.config.read_bytes())
        response = subprocess.CompletedProcess([], 255, stdout="", stderr="An error occurred (ExpiredToken): " + VALUES["aws_session_token"])
        with patch("configure_lab.subprocess.run", return_value=response):
            with self.assertRaisesRegex(ConfigurationError, "ExpiredToken") as error:
                self.configure()
        self.assertNotIn(VALUES["aws_session_token"], str(error.exception))
        self.assertEqual(before, (self.credentials.read_bytes(), self.config.read_bytes()))

    def test_clipboard_reads_the_complete_aws_details_block(self):
        block = "[default]\n" + "\n".join(f"{key}={value}" for key, value in VALUES.items())
        self.assertEqual(clipboard_values(block), VALUES)

    def test_malformed_clipboard_does_not_echo_its_contents(self):
        secret = VALUES["aws_secret_access_key"]
        for content in ("malformed " + secret, "[default]\naws_access_key_id=" + VALUES["aws_access_key_id"]):
            with self.subTest(content_type="invalid block"):
                with self.assertRaises(ConfigurationError) as error:
                    clipboard_values(content)
                self.assertNotIn(secret, str(error.exception))

    def test_invalid_existing_configuration_is_preserved(self):
        self.config.write_text("invalid existing config")
        before = self.credentials.read_bytes()
        with patch("configure_lab.validate_aws"):
            with self.assertRaisesRegex(ConfigurationError, "formato invalido"):
                self.configure()
        self.assertEqual(self.credentials.read_bytes(), before)
        self.assertEqual(self.config.read_text(), "invalid existing config")


if __name__ == "__main__":
    unittest.main()
