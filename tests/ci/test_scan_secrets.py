import io
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from scripts.ci.scan_secrets import (
    MAX_FILE_BYTES,
    is_supported_text_file,
    main,
    scan_repository,
    scan_text,
)


class SecretScannerTests(unittest.TestCase):
    def test_detects_openrouter_key_without_returning_secret_value(self):
        secret = "sk-or-v1-" + ("A" * 40)

        findings = scan_text("ops/STATUS.md", "OpenRouter: " + secret)

        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0].rule, "OPENROUTER_API_KEY")
        self.assertEqual(findings[0].path, "ops/STATUS.md")
        self.assertEqual(findings[0].line, 1)
        self.assertNotIn(secret, repr(findings))

    def test_detects_github_and_private_key_markers(self):
        private_marker = "-----BEGIN " + "PRIVATE KEY-----"
        content = (
            "token=ghp_" + ("B" * 40) + "\n"
            + private_marker + "\n"
        )

        findings = scan_text("secrets.txt", content)

        self.assertEqual(
            [finding.rule for finding in findings],
            ["GITHUB_TOKEN", "PRIVATE_KEY"],
        )

    def test_does_not_flag_short_placeholders_or_prefix_mentions(self):
        content = (
            "OpenRouter keys start with sk-or-v1-.\n"
            "API_TOKEN=your_token_here\n"
            "Example: sk-or-v1-placeholder\n"
        )

        self.assertEqual(scan_text("README.md", content), [])

    def test_ignores_repeated_character_documentation_placeholder(self):
        placeholder = "sk-" + ("X" * 40)

        findings = scan_text(
            "kb/example.html",
            "export OPENAI_API_KEY=" + placeholder,
        )

        self.assertEqual(findings, [])

    def test_detects_non_repeated_secret_even_if_it_contains_example(self):
        secret = "sk-or-v1-" + "example" + "A1B2C3D4E5F6G7H8I9J0K"

        findings = scan_text("ops/config.env", "OPENROUTER_API_KEY=" + secret)

        self.assertEqual([finding.rule for finding in findings], ["OPENROUTER_API_KEY"])

    def test_reports_specific_provider_rule_once_for_assignment(self):
        secret = "sk-proj-" + ("P" * 32)

        findings = scan_text(
            "config.env",
            'OPENAI_API_KEY="' + secret + '"',
        )

        self.assertEqual([finding.rule for finding in findings], ["OPENAI_API_KEY"])

    def test_supported_file_classifier_includes_hidden_env_and_key_files(self):
        for path in (".env", ".env.production", "id_rsa.pem", "id_rsa.key", "config.ini"):
            with self.subTest(path=path):
                self.assertTrue(is_supported_text_file(Path(path)))
        self.assertFalse(is_supported_text_file(Path("screenshot.png")))

    def test_repository_scan_skips_dependency_directories(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "ops").mkdir()
            (root / "node_modules" / "sample").mkdir(parents=True)
            (root / "ops" / "STATUS.md").write_text(
                "token=sk-or-v1-" + ("C" * 40), encoding="utf-8"
            )
            (root / "node_modules" / "sample" / "fixture.md").write_text(
                "token=sk-or-v1-" + ("D" * 40), encoding="utf-8"
            )

            findings = scan_repository(root)

        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0].path, "ops/STATUS.md")

    def test_oversized_supported_text_file_is_reported_as_unscanned(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "large.md").write_text(
                "A" * (MAX_FILE_BYTES + 1), encoding="utf-8"
            )

            findings = scan_repository(root)

        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0].path, "large.md")
        self.assertEqual(findings[0].rule, "UNSCANNED_FILE_TOO_LARGE")

    def test_cli_fails_closed_and_never_echoes_the_secret(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "ops").mkdir()
            secret = "sk-or-v1-" + ("E" * 40)
            (root / "ops" / "STATUS.md").write_text(
                "token=" + secret, encoding="utf-8"
            )

            output = io.StringIO()
            with redirect_stdout(output):
                exit_code = main(["--root", str(root)])

        self.assertEqual(exit_code, 1)
        self.assertIn("ops/STATUS.md", output.getvalue())
        self.assertIn("OPENROUTER_API_KEY", output.getvalue())
        self.assertNotIn(secret, output.getvalue())

    def test_scans_utf16_env_instead_of_skipping_secret(self):
        secret = "sk-or-v1-" + ("F" * 40)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / ".env.production").write_bytes(
                ("OPENROUTER_API_KEY=" + secret + "\n").encode("utf-16")
            )
            findings = scan_repository(root)

        self.assertEqual([(item.rule, item.line) for item in findings], [("OPENROUTER_API_KEY", 1)])
        self.assertNotIn(secret, repr(findings))

    def test_scans_utf32_env_instead_of_skipping_secret(self):
        secret = "sk-or-v1-" + ("H" * 40)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / ".env.production").write_bytes(
                ("OPENROUTER_API_KEY=" + secret + "\n").encode("utf-32")
            )
            findings = scan_repository(root)

        self.assertEqual([(item.rule, item.line) for item in findings], [("OPENROUTER_API_KEY", 1)])
        self.assertNotIn(secret, repr(findings))

    def test_fails_closed_for_nul_file_without_supported_encoding_marker(self):
        secret = "sk-or-v1-" + ("G" * 40)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / ".env").write_bytes(("OPENROUTER_API_KEY=" + secret).encode("utf-16-le"))
            findings = scan_repository(root)

        self.assertEqual([(item.rule, item.line) for item in findings], [("UNSCANNED_FILE_CONTAINS_NUL", 0)])
        self.assertNotIn(secret, repr(findings))

    def test_fails_closed_for_invalid_utf8_text_file(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / ".env").write_bytes(b"API_KEY=\xff\xfe\xfa")
            findings = scan_repository(root)

        self.assertEqual([(item.rule, item.line) for item in findings], [("UNSCANNED_FILE_INVALID_ENCODING", 0)])

if __name__ == "__main__":
    unittest.main()
