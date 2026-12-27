# /// script
# requires-python = ">=3.11"
# ///
"""A few words on what each test picture shows, so a label on a sheet says what the sprite is of.

pictures.json goes by photo, the part of a picture's name before the first "_". Its words hold for
every model and try of that photo. The pictures themselves stay outside the repo.

  uv run pictures.py --self-test
"""
import argparse, json
from pathlib import Path

PICTURES = json.loads(Path(__file__).with_name("pictures.json").read_text())


def words(stem):
    """The words for a picture or photo, "" for one that isn't listed."""
    return PICTURES.get(stem.split("_")[0], "")


def named(label, stem):
    """The label, with the picture's words after it when there are any."""
    return f"{label}: {words(stem)}" if words(stem) else label


def self_test():
    assert words("01_model_trainer_1") == words("01") != "" and words("99_model_trainer_1") == ""
    assert named("photo 01", "01") == f"photo 01: {words('01')}" and named("photo 99", "99") == "photo 99"
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    if p.parse_args().self_test:
        self_test()
    else:
        p.error("only --self-test runs by itself")
