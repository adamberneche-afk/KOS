#!/usr/bin/env bash
# Downloads actionlint, the workflow-file linter, into the current folder.
# Run by .github/workflows/gas-lint.yml and watchdog.yml, on Linux x86-64.
#
# A failed download is tried again five times over about half a minute, since
# GitHub's file servers sometimes answer 503. The file must match SHA256, so a
# cut-off, changed or wrong file fails here and is never run.
#
# To change the version, set VERSION, and SHA256 from the release's
# actionlint_<version>_checksums.txt (the linux_amd64.tar.gz line).
# ACTIONLINT_URL is for the test (tests/tools/watchdog-check.test.js).
set -euo pipefail

VERSION=1.7.7
SHA256=023070a287cd8cccd71515fedc843f1985bf96c436b7effaecce67290e7e0757
URL="${ACTIONLINT_URL:-https://github.com/rhysd/actionlint/releases/download/v${VERSION}/actionlint_${VERSION}_linux_amd64.tar.gz}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL --retry 5 --retry-all-errors --retry-max-time 180 --connect-timeout 10 --max-time 60 -o "$work/actionlint.tar.gz" "$URL"
echo "$SHA256  $work/actionlint.tar.gz" | sha256sum --check --status || {
  echo "actionlint ${VERSION}: the downloaded file doesn't match its published checksum, so it wasn't used." >&2
  exit 1
}
tar -xzf "$work/actionlint.tar.gz" actionlint
./actionlint -version
