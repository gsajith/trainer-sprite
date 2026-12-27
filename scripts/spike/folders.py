"""Keep photos, sprites and logs out of the repo, which is public."""
import argparse
from pathlib import Path


def outside_repo(text):
    """The type of a folder argument. A folder inside any git checkout is refused, this repo's worktrees included."""
    path = Path(text).resolve()
    for folder in (path, *path.parents):
        if (folder / ".git").exists():
            raise argparse.ArgumentTypeError(f"{path} is inside the git repo {folder}, where its files could be committed")
    return Path(text)
