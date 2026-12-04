#!/usr/bin/env bash
# Prefer the GitHub runner's existing system libraries. Reinstalling OS
# dependencies on every run leaves offline browser tests at the mercy of APT.
set -euo pipefail

if [[ $# != 1 ]]; then
  echo "Usage: $0 ABSOLUTE_NPM_PREFIX" >&2
  exit 2
fi
prefix=$1
playwright="$prefix/node_modules/.bin/playwright"

if [[ ! -x "$playwright" ]]; then
  echo "Playwright must be installed in $prefix before Chromium setup." >&2
  exit 2
fi

probe_chromium() {
  node - "$prefix/node_modules/playwright" <<'NODE'
const { chromium } = require(process.argv[2]);
(async () => {
  const browser = await chromium.launch({ headless: true, timeout: 15000 });
  try {
    const page = await browser.newPage();
    await page.goto('data:text/html,<title>CI Chromium probe</title>', { timeout: 10000 });
    if (await page.title() !== 'CI Chromium probe') throw new Error('Chromium smoke check failed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
NODE
}

"$playwright" install chromium --only-shell

if probe_chromium; then
  echo "Chromium is ready with the runner's existing libraries."
  exit 0
fi

echo "Chromium did not start; checking Ubuntu dependencies." >&2
for attempt in 1 2; do
  if timeout 180s "$playwright" install-deps chromium; then
    # This probe is intentionally mandatory; a failed browser must fail CI.
    probe_chromium
    exit 0
  fi
  if [[ "$attempt" == 1 ]]; then sleep 5; fi
done
echo "Could not install Chromium system dependencies after two attempts." >&2
exit 1
