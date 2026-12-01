"""Exercise CI Chromium setup independently of browser and APT downloads."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/setup_ci_chromium.sh"


class SetupCiChromiumTests(unittest.TestCase):
    def run_setup(self, mode):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            prefix = root / "npm prefix"
            cli_dir = prefix / "node_modules/.bin"
            cli_dir.mkdir(parents=True)
            trace = root / "trace"

            def executable(path, body):
                path.write_text("#!/usr/bin/env bash\n" + body)
                path.chmod(0o755)

            executable(cli_dir / "playwright", r'''
echo "$*" >> "$TRACE"
case "$1" in
  install) [[ "$MODE" != download-fails ]] ;;
  install-deps)
    [[ "$MODE" != deps-fail ]] || exit 1
    touch "$TRACE.deps-installed" ;;
  *) exit 2 ;;
esac
''')
            executable(bin_dir / "node", r'''
cat >/dev/null
echo probe >> "$TRACE"
if [[ "$MODE" == ready ]]; then exit 0; fi
if [[ "$MODE" == fallback && -f "$TRACE.deps-installed" ]]; then exit 0; fi
exit 1
''')
            executable(bin_dir / "sleep", "exit 0\n")
            env = dict(os.environ, PATH=f"{bin_dir}:{os.environ['PATH']}", TRACE=str(trace), MODE=mode)
            result = subprocess.run(
                ["bash", str(SCRIPT), str(prefix)], text=True, env=env,
                capture_output=True, timeout=10,
            )
            return result, trace.read_text().splitlines()

    def test_uses_existing_libraries_without_apt(self):
        result, trace = self.run_setup("ready")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(trace, ["install chromium --only-shell", "probe"])

    def test_missing_libraries_trigger_apt_and_second_browser_probe(self):
        result, trace = self.run_setup("fallback")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(trace, ["install chromium --only-shell", "probe", "install-deps chromium", "probe"])

    def test_failed_apt_is_retried_once_then_fails(self):
        result, trace = self.run_setup("deps-fail")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(trace, ["install chromium --only-shell", "probe",
                                 "install-deps chromium", "install-deps chromium"])

    def test_browser_still_broken_after_apt_fails_ci(self):
        result, trace = self.run_setup("probe-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(trace, ["install chromium --only-shell", "probe", "install-deps chromium", "probe"])

    def test_browser_download_failure_is_not_hidden(self):
        result, trace = self.run_setup("download-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(trace, ["install chromium --only-shell"])


if __name__ == "__main__":
    unittest.main()
