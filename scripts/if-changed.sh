#!/usr/bin/env bash
# Runs a command only when the branch changes one of these paths: bash scripts/if-changed.sh <path>... -- <command>...
# For slow lines of .github/local-checks. When git can't tell, the command runs.
set -uo pipefail
paths=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do paths+=("$1"); shift; done
[ $# -gt 1 ] && [ ${#paths[@]} -gt 0 ] || { echo "usage: if-changed.sh <path>... -- <command>..." >&2; exit 2; }
shift
# --no-renames, so a file that moved away still counts.
if git diff --quiet --no-renames "$(git merge-base origin/main HEAD)" HEAD -- "${paths[@]}"; then
  echo "Skipped: the branch changes nothing in ${paths[*]}."
  exit
fi
exec "$@"
