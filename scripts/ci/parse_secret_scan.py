"""Run the existing detector policy and report only a verdict and count."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


EXCLUDE_FILES = (
    r".*backup.*|.*dashboards/.*|.*blog/.*|.*docs/sales/.*|.*\.git/.*"
    r"|.*__pycache__/.*|.*node_modules/.*|.*\.pytest_cache/.*|.*\.hermes-tmp-idempotency/.*"
    r"|^\.secrets\.baseline$"  # Preserve the built-in exclusion of the original baseline.
)
EXCLUDE_SECRETS = r".*placeholder.*|.*example.*"


def fingerprints(path):
    """Validate the detector's existing baseline/result format and identify findings."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("version"), str)
        or not data["version"]
        or not isinstance(data.get("plugins_used"), list)
        or not data["plugins_used"]
        or not isinstance(data.get("filters_used"), list)
        or not isinstance(data.get("results"), dict)
        or not isinstance(data.get("generated_at"), str)
        or not data["generated_at"]
    ):
        raise ValueError("invalid scan document")
    for field, key in (("plugins_used", "name"), ("filters_used", "path")):
        if any(not isinstance(item, dict) or not isinstance(item.get(key), str)
               or not item[key] for item in data[field]):
            raise ValueError("invalid scan configuration")
    found = set()
    for filename, findings in data["results"].items():
        if not filename or not isinstance(findings, list):
            raise ValueError("invalid scan entry")
        for finding in findings:
            if (
                not isinstance(finding, dict)
                or finding.get("filename") != filename
                or not isinstance(finding.get("type"), str)
                or not finding["type"]
                or not isinstance(finding.get("hashed_secret"), str)
                or not finding["hashed_secret"]
            ):
                raise ValueError("invalid scan finding")
            found.add((filename, finding["type"], finding["hashed_secret"]))
    return found


def count_new_findings(root):
    baseline = root / ".secrets.baseline"
    approved = fingerprints(baseline)
    with tempfile.TemporaryDirectory(prefix="pd-secret-scan-") as work:
        candidate = Path(work) / ".secrets.baseline"
        shutil.copyfile(baseline, candidate)
        candidate.chmod(0o600)
        # With --baseline, detect-secrets writes its updated JSON to that file,
        # not stdout. Require an actual rewrite to avoid accepting the input.
        before = candidate.stat().st_mtime_ns
        subprocess.run(
            [sys.executable, "-m", "detect_secrets", "scan", "--all-files",
             "--baseline", str(candidate), "--exclude-files", EXCLUDE_FILES,
             "--exclude-secrets", EXCLUDE_SECRETS, "."],
            cwd=root, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, check=True,
        )
        if candidate.stat().st_mtime_ns == before:
            raise ValueError("scan did not update its result")
        return len(fingerprints(candidate) - approved)


def main(root=None):
    try:
        total = count_new_findings(Path.cwd() if root is None else root)
    except (OSError, ValueError, subprocess.SubprocessError, RecursionError):
        print("SECRET_SCAN_RESULT=error")
        return 1
    print(f"FINDINGS_TOTAL={total}")
    print("SECRET_SCAN_RESULT=failure" if total else "SECRET_SCAN_RESULT=success")
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
