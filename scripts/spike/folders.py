"""Keep photos, sprites and logs out of the repo, which is public."""
import argparse, contextlib, io
from pathlib import Path


def outside_repo(text):
    """The type of a folder argument. A folder inside any git checkout is refused, this repo's worktrees included."""
    path = Path(text).resolve()
    for folder in (path, *path.parents):
        if (folder / ".git").exists():
            raise argparse.ArgumentTypeError(f"{path} is inside the git repo {folder}, where its files could be committed")
    return Path(text)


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
