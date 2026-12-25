import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts.ci import parse_secret_scan as gate


def document(findings=None):
    return {
        "version": "1.5.0",
        "plugins_used": [{"name": "SyntheticDetector"}],
        "filters_used": [],
        "generated_at": "2026-01-01T00:00:00Z",
        "results": {} if findings is None else findings,
    }


def finding(filename, identifier, line=5):
    return {"filename": filename, "type": "Synthetic",
            "hashed_secret": identifier, "line_number": line}


class SecretScanGate(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        self.baseline = self.root / ".secrets.baseline"
        self.original = json.dumps(document({"fixture.txt": [finding("fixture.txt", "baseline-id")]}))
        self.baseline.write_text(self.original, encoding="utf-8")

    def run_gate(self, result):
        out = io.StringIO()

        def scanner(args, **kwargs):
            self.assertEqual(kwargs["stdout"], subprocess.DEVNULL)
            self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
            self.assertTrue(kwargs["check"])
            candidate = Path(args[args.index("--baseline") + 1])
            self.assertNotEqual(candidate.parent, self.root)
            self.assertEqual(candidate.read_text(encoding="utf-8"), self.original)
            if isinstance(result, BaseException):
                raise result
            candidate.unlink()
            if result is not None:
                candidate.write_text(result, encoding="utf-8")
                os.utime(candidate, (1, 1))

        with patch.object(gate.subprocess, "run", side_effect=scanner), contextlib.redirect_stdout(out):
            code = gate.main(self.root)
        self.assertEqual(self.baseline.read_text(encoding="utf-8"), self.original)
        return code, out.getvalue().splitlines()

    def assert_error(self, result):
        self.assertEqual(self.run_gate(result), (1, ["SECRET_SCAN_RESULT=error"]))

    def test_empty_results_succeed(self):
        self.assertEqual(self.run_gate(json.dumps(document())),
                         (0, ["FINDINGS_TOTAL=0", "SECRET_SCAN_RESULT=success"]))

    def test_existing_fingerprint_at_a_new_line_succeeds(self):
        d = document({"fixture.txt": [finding("fixture.txt", "baseline-id", line=17)]})
        self.assertEqual(self.run_gate(json.dumps(d)),
                         (0, ["FINDINGS_TOTAL=0", "SECRET_SCAN_RESULT=success"]))

    def test_only_new_fingerprints_fail_without_details(self):
        d = document({"fixture.txt": [finding("fixture.txt", "baseline-id"),
                                     finding("fixture.txt", "synthetic-new-id")]})
        self.assertEqual(self.run_gate(json.dumps(d)),
                         (1, ["FINDINGS_TOTAL=1", "SECRET_SCAN_RESULT=failure"]))

    def test_no_output_fails(self):
        self.assert_error(None)

    def test_empty_output_fails(self):
        self.assert_error("")

    def test_invalid_json_fails(self):
        self.assert_error("not JSON")

    def test_wrong_schema_fails(self):
        for d in ({}, document({"fixture.txt": 0}), document({"fixture.txt": [{}]})):
            with self.subTest(document_type=type(d).__name__):
                self.assert_error(json.dumps(d))

    def test_scanner_error_fails_without_details(self):
        self.assert_error(subprocess.CalledProcessError(3, ["do-not-print"], stderr=b"do-not-print"))

    def test_success_without_new_output_fails(self):
        out = io.StringIO()
        with patch.object(gate.subprocess, "run"), contextlib.redirect_stdout(out):
            code = gate.main(self.root)
        self.assertEqual((code, out.getvalue().splitlines()), (1, ["SECRET_SCAN_RESULT=error"]))

    def test_missing_baseline_fails_without_running_the_detector(self):
        self.baseline.unlink()
        out = io.StringIO()
        with patch.object(gate.subprocess, "run") as scan, contextlib.redirect_stdout(out):
            code = gate.main(self.root)
        scan.assert_not_called()
        self.assertEqual((code, out.getvalue().splitlines()), (1, ["SECRET_SCAN_RESULT=error"]))
