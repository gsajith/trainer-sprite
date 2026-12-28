#!/usr/bin/env bash
# Runs a command only when the branch changes one of these paths: bash scripts/if-changed.sh <path>... -- <command>...
# For slow lines of .github/local-checks. When git can't tell, the command runs.
set -uo pipefail
paths=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do paths+=("$1"); shift; done
[ $# -gt 1 ] && [ ${#paths[@]} -gt 0 ] || { echo "usage: if-changed.sh <path>... -- <command>..." >&2; exit 2; }
shift
cd "$(git rev-parse --show-toplevel)" || exit 2
base=$(git merge-base origin/main HEAD)
# A path that is nowhere, such as a renamed folder, would skip the check for good.
for path in "${paths[@]}"; do
  git cat-file -e "HEAD:$path" 2>/dev/null || git cat-file -e "$base:$path" 2>/dev/null || { echo "if-changed.sh: no $path here or on main" >&2; exit 2; }
done
# --no-renames, so a file that moved away still counts.
if git diff --quiet --no-renames "$base" HEAD -- "${paths[@]}"; then
  echo "Skipped: the branch changes nothing in ${paths[*]}."
  exit
fi
exec "$@"
