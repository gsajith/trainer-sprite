#!/usr/bin/env bash
# Runs the self-test of every Python script under a folder: bash scripts/self-tests.sh scripts/spike
# Fails when a script that can be run has no --self-test, so a new script can't skip it. uv takes
# each script's dependencies from its own header. Also fails a script that takes `--out` with a
# folder inside the repo: it must be `type=outside_repo` (folders.py). A default on it fails too,
# because argparse doesn't put every default through that check.
# Every Python file, modules too, must parse on the oldest Python its header allows and assign no
# constant twice (source_checks.py). A file with no header goes by the oldest one in the folder.
set -uo pipefail

scripts=$(grep -rlE --include='*.py' "__name__ *== *[\"']__main__" "$1" | sort)
[ -n "$scripts" ] || { echo "no scripts in $1"; exit 1; }
failed=0
oldest() { sed -nE 's/^# requires-python *= *">=(3\.[0-9]+).*/\1/p' "$@" | sort -t. -k2n | head -1; }
files=$(find "$1" -name '*.py' | sort)
# shellcheck disable=SC2086 # no spaces in script names
folder_oldest=$(oldest $files)
while read -r file; do
  version=$(oldest "$file")
  uv run --managed-python --no-project --python "${version:-${folder_oldest:-3.12}}" "$(dirname "$0")/source_checks.py" "$file" </dev/null || failed=1
done <<<"$files"
while read -r script; do
  echo "== $script"
  if ! grep -qE "add_argument\([\"']--self-test" "$script"; then
    echo "no --self-test: add one that checks the script without paid calls"
    failed=1
    continue
  fi
  run=(uv run --managed-python --python 3.12 "$script")
  "${run[@]}" --self-test </dev/null || failed=1
  # Asked, not read from the source, so it holds however the argument is written.
  said=$("${run[@]}" --out "$(dirname "$script")/new-run" --self-test </dev/null 2>&1)
  if ! grep -qE "inside the git repo|unrecognized arguments: --out" <<<"$said"; then
    echo "--out takes a folder in the repo: add type=outside_repo from folders.py"
    failed=1
  fi
  # The call that names --out, joined into one line, with one level of brackets inside it.
  if tr '\n' ' ' <"$script" | grep -oE "add_argument\(([^()]|\([^()]*\))*\)" | grep -E "[\"']--out[\"']" | grep -q "default="; then
    echo "--out has a default: take it out, as argparse may not check it"
    failed=1
  fi
done <<<"$scripts"
exit $failed
