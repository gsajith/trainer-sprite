"""Keep photos, sprites and logs out of the repo, which is public, and find the pictures there."""
import argparse, contextlib, io
from pathlib import Path


def outside_repo(text):
    """The type of a folder argument. A folder inside any git checkout is refused, this repo's worktrees included."""
    path = Path(text).resolve()
    for folder in (path, *path.parents):
        if (folder / ".git").exists():
            raise argparse.ArgumentTypeError(f"{path} is inside the git repo {folder}, where its files could be committed")
    return Path(text)


def new_folder(path):
    """Makes a folder for a run's output. One that holds anything is refused, so no run writes over its own input, a raw
    picture that cost money, or an earlier run's sprites."""
    path.mkdir(parents=True, exist_ok=True)
    if any(path.iterdir()):
        raise SystemExit(f"{path} isn't empty: give another --out")


def with_hard(folders):
    """The folders of raw pictures, and the hard/ beside each: drawings that showed a fault the test trainers don't
    show. Every sheet and count goes through this, so a new hard picture is in all of them."""
    beside = [folder.resolve().parent / "hard" for folder in folders]
    once = {}  # a folder may be given twice, or be the hard/ of another
    for folder in [*folders, *(hard for hard in beside if hard.is_dir())]:
        once.setdefault(folder.resolve(), folder)
    return list(once.values())


def refuses_repo(parser, *flags):
    """For the self-tests: each of these arguments turns down a folder in this repo."""
    for flag in flags:
        said = io.StringIO()
        try:
            with contextlib.redirect_stderr(said):
                parser.parse_args([flag, str(Path(__file__).parent / "new-run")])
        except SystemExit:
            assert "inside the git repo" in said.getvalue(), said.getvalue()
        else:
            raise AssertionError(f"{flag} took a folder inside the repo")
