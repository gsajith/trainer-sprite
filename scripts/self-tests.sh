#!/usr/bin/env bash
# Runs the self-test of every Python script under a folder, four at a time:
# bash scripts/self-tests.sh scripts/spike
# Ends with a FAILED line for each script or file that failed.
# Fails when a script that can be run has no --self-test, so a new script can't skip it. uv takes
# each script's dependencies from its own header. Also fails a script that takes `--out` with a
# folder inside the repo: it must be `type=outside_repo` (folders.py). A default on it fails too,
# because argparse doesn't put every default through that check.
# Every Python file, modules too, must parse on the oldest Python its header allows and assign no
# constant twice (source_checks.py). A file with no header goes by the oldest one in the folder.
# Last, each .breaks file: what it lists is broken in a copy, and the self-test of the script it is named after has to fail
# (breaks.py).
set -uo pipefail

scripts=$(grep -rlE --include='*.py' "__name__ *== *[\"']__main__" "$1" | sort)
[ -n "$scripts" ] || { echo "no scripts in $1"; exit 1; }
failed=()
oldest() { sed -nE 's/^# requires-python *= *">=(3\.[0-9]+).*/\1/p' "$@" | sort -t. -k2n | head -1; }
files=$(find "$1" -name '*.py' | sort)
# shellcheck disable=SC2086 # no spaces in script names
folder_oldest=$(oldest $files)
while read -r file; do
  version=$(oldest "$file")
  uv run --managed-python --no-project --python "${version:-${folder_oldest:-3.12}}" "$(dirname "$0")/source_checks.py" "$file" </dev/null || failed+=("$file")
done <<<"$files"

check() {
  local script=$1 bad=0 run said
  echo "== $script"
  if ! grep -qE "add_argument\([\"']--self-test" "$script"; then
    echo "no --self-test: add one that checks the script without paid calls"
    return 1
  fi
  run=(uv run --managed-python --python 3.12 "$script")
  "${run[@]}" --self-test </dev/null || bad=1
  # Asked, not read from the source, so it holds however the argument is written.
  said=$("${run[@]}" --out "$(dirname "$script")/new-run" --self-test </dev/null 2>&1)
  if ! grep -qE "inside the git repo|unrecognized arguments: --out" <<<"$said"; then
    echo "--out takes a folder in the repo: add type=outside_repo from folders.py"
    bad=1
  fi
  # The call that names --out, joined into one line, with one level of brackets inside it.
  if tr '\n' ' ' <"$script" | grep -oE "add_argument\(([^()]|\([^()]*\))*\)" | grep -E "[\"']--out[\"']" | grep -q "default="; then
    echo "--out has a default: take it out, as argparse may not check it"
    bad=1
  fi
  return $bad
}
export -f check

# Four at a time. Each script writes to its own log, printed afterwards in order, so their lines
# don't mix. A "start" with no "done" names a script that hung.
# A script passes only if it left an .ok file, so one that never ran fails.
logs=$(mktemp -d)
# One log per path. `_` is escaped before `/`, so a/b.py and a_b.py don't share one.
log_of() { local name=${1//_/_u}; echo "$logs/${name//\//_s}"; }
export logs
export -f log_of
trap 'rm -rf "$logs"' EXIT
# shellcheck disable=SC2016 # the inner bash expands these
xargs -P 4 -I {} bash -c 'echo "start $1" >&2; log=$(log_of "$1"); check "$1" >"$log" 2>&1 && touch "$log.ok"; echo "done $1" >&2' _ {} <<<"$scripts"
while read -r script; do
  log=$(log_of "$script")
  cat "$log"
  [ -e "$log.ok" ] || failed+=("$script")
done <<<"$scripts"
while read -r list; do
  echo "== $list"
  uv run --managed-python --no-project --python 3.12 "$(dirname "$0")/breaks.py" "$list" </dev/null 2>&1 || failed+=("$list")
done < <(find "$1" -name '*.breaks' | sort)

[ ${#failed[@]} -eq 0 ] || { printf 'FAILED: %s\n' "${failed[@]}"; exit 1; }
