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
# (breaks.py). A list that a line of .github/local-checks runs is left to that line.
# Prints the seconds of each script, and fails when all of it takes over BUDGET.
set -uo pipefail

# Seconds of one of the four places at a time: half the minutes that .github/workflows/checks.yml gives the job, four times.
# The rest is for a slow runner.
BUDGET=${SELF_TESTS_BUDGET:-960}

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
xargs -P 4 -I {} bash -c 'echo "start $1" >&2; log=$(log_of "$1"); TIMEFORMAT=%R; { time check "$1" >"$log" 2>&1 && touch "$log.ok"; } 2>"$log.seconds"; echo "done $1" >&2' _ {} <<<"$scripts"
while read -r script; do
  log=$(log_of "$script")
  cat "$log"
  [ -e "$log.ok" ] || failed+=("$script")
done <<<"$scripts"
# Without comments, which local-check.sh takes out too, so only a line that runs the list counts.
local_checks=$(sed 's/ *#.*//' "$(dirname "$0")/../.github/local-checks")
TIMEFORMAT=%R
while read -r list; do
  echo "== $list"
  if grep -qE "scripts/breaks\.py (scripts/)?${list//./\\.}\$" <<<"$local_checks"; then
    echo "left to .github/local-checks"
    continue
  fi
  { time uv run --managed-python --no-project --python 3.12 "$(dirname "$0")/breaks.py" "$list" </dev/null 2>&1 || failed+=("$list"); } 2>"$(log_of "$list").seconds"
done < <(find "$1" -name '*.breaks' | sort)

# breaks.py runs four self-tests at a time, so its seconds count four times.
echo "== seconds"
while read -r file; do
  if [ -e "$(log_of "$file").seconds" ]; then echo "$(tail -1 "$(log_of "$file").seconds") $file"; fi
done < <(echo "$scripts"; find "$1" -name '*.breaks') |
  awk -v budget="$BUDGET" '{ n = $1 * ($2 ~ /\.breaks$/ ? 4 : 1); sum += n; printf "%7.1f %s\n", n, $2 | "sort -rn" }
    END { close("sort -rn"); printf "%7.1f of %d in all\n", sum, budget; exit sum > budget }' || failed+=("over the budget of $BUDGET seconds: make a self-test shorter or move work to .github/local-checks. A slow or busy machine can cause it too")

[ ${#failed[@]} -eq 0 ] || { printf 'FAILED: %s\n' "${failed[@]}"; exit 1; }
