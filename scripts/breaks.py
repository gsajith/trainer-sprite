"""Shows that a script's self-test fails when what it guards is broken: uv run scripts/breaks.py scripts/spike/draw.breaks
runs draw.py's. scripts/self-tests.sh does so for every .breaks file that .github/local-checks doesn't name.

A list is TOML, with one [[break]] for each:
  name  what is broken
  file  the file to break, from the top of the repo
  old   text that is in it exactly once
  new   what to put there
  says  words of the message the self-test then fails with, so that a mere crash doesn't count
Each break is made in a copy of the repo of its own, so nothing here changes. One more copy stays whole, and the self-test has
to pass there: in a copy where it always fails, a break would show nothing.
"""
import os, shutil, subprocess, sys, tempfile, tomllib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

listed = Path(sys.argv[1]).resolve()
root = Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=listed.parent, capture_output=True, text=True, check=True).stdout.strip()).resolve()
script = listed.with_suffix(".py").relative_to(root)
# With the files git doesn't know yet, and without the ignored ones, such as .env.local.
names = subprocess.run(["git", "ls-files", "-coz", "--exclude-standard"], cwd=root, capture_output=True, text=True, check=True).stdout.split("\0")
files = [name for name in names if (root / name).is_file()]
# Without the provider's token, as a break could take out the very thing that keeps a self-test from paying.
env = {name: value for name, value in os.environ.items() if name != "AI_GATEWAY_TOKEN"}


def self_test(change=None):
    """How the self-test ends in a new copy, with the one file changed: its exit code and what it printed."""
    with tempfile.TemporaryDirectory() as copy:
        for name in files:
            Path(copy, name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(root / name, Path(copy, name))
        Path(copy, ".git").mkdir()  # for the self-tests that check that a folder in a repo is refused
        if change:
            Path(copy, change["file"]).write_text(change["text"])
        ran = subprocess.run(["uv", "run", "--managed-python", "--python", "3.12", script, "--self-test"], cwd=copy, env=env,
                             stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    return ran.returncode, ran.stdout


def fault(one):
    """What is wrong with this break, or None when the self-test catches it."""
    if one["file"] not in files:  # nor is a path that leads out of the copy
        return f"no longer applies: {one['file']} isn't a file of this repo"
    text = (root / one["file"]).read_text()
    if text.count(one["old"]) != 1 or one["old"] == one["new"]:
        return f"no longer applies: its old text is {text.count(one['old'])} times in {one['file']}, and has to be there once and differ from the new"
    code, said = self_test({"file": one["file"], "text": text.replace(one["old"], one["new"])})
    if code == 0:
        return f"stayed green: {script} --self-test passes without what it should guard"
    if one["says"] not in said:
        return f"failed without saying {one['says']!r}:\n{said[-2000:]}"


breaks = tomllib.loads(listed.read_text()).get("break", [])
if not breaks:
    sys.exit(f"{listed.name} lists no breaks")
with ThreadPoolExecutor(4) as pool:
    whole, faults = pool.submit(self_test), list(pool.map(fault, breaks))
code, said = whole.result()
if code:
    sys.exit(f"{listed.name} shows nothing: {script} --self-test fails in a copy with nothing broken:\n{said[-2000:]}")
for one, wrong in zip(breaks, faults):
    print(f"{listed.name}: {one['name']}: {wrong or 'caught'}")
sys.exit(any(faults))
