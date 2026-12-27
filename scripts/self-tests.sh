#!/usr/bin/env bash
# Runs the self-test of every Python script under a folder: bash scripts/self-tests.sh scripts/spike
# Fails when a script that can be run has no --self-test, so a new script can't skip it. uv takes
# each script's dependencies from its own header.
set -uo pipefail

scripts=$(grep -rlE --include='*.py' "__name__ *== *[\"']__main__" "$1" | sort)
[ -n "$scripts" ] || { echo "no scripts in $1"; exit 1; }
failed=0
while read -r script; do
  echo "== $script"
  if ! grep -qE "add_argument\([\"']--self-test" "$script"; then
    echo "no --self-test: add one that checks the script without paid calls"
    failed=1
    continue
  fi
  uv run --managed-python --python 3.12 "$script" --self-test </dev/null || failed=1
done <<<"$scripts"
exit $failed
