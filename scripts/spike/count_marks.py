# /// script
# requires-python = ">=3.11"
# ///
"""Count the marks given by eye, so no count is made by hand.

  uv run count_marks.py --marks FILE.csv
      prints, for each cleanup and feature, how many pictures are marked ok
  uv run count_marks.py --self-test

FILE has a row per picture and cleanup, with the columns picture and cleanup, then one per feature,
such as eyes or mouth. A mark is ok or no, and empty where the picture doesn't have the feature. An
optional column "tuned" says yes for a picture the steps were tuned on: the count without those
follows in brackets.
"""
import argparse, csv, io
from pathlib import Path

NOT_FEATURES = ("picture", "cleanup", "tuned")


def count(file):
    """A line per cleanup, from an open CSV."""
    rows = list(csv.DictReader(file))
    if not rows or not {"picture", "cleanup"} <= rows[0].keys():
        raise SystemExit("the marks need the columns picture and cleanup, and at least one row")
    features = [name for name in rows[0] if name not in NOT_FEATURES]
    seen, totals = set(), {}  # totals[cleanup][feature]: ok, marked, ok and marked among those not tuned on
    for row in rows:
        key = row["picture"], row["cleanup"]
        if key in seen:
            raise SystemExit(f"{key[0]} is marked twice for {key[1]}")
        seen.add(key)
        if None in row or None in row.values():
            raise SystemExit(f"{key[0]}: the row has more or fewer cells than the header")
        fresh = row.get("tuned", "").strip().lower() != "yes"
        for feature in features:
            mark = row[feature].strip().lower()
            if mark not in ("ok", "no", ""):
                raise SystemExit(f"{key[0]}, {feature}: {row[feature]!r} is not ok, no or empty")
            if mark:
                of = totals.setdefault(row["cleanup"], {}).setdefault(feature, [0, 0, 0, 0])
                for i, add in enumerate((mark == "ok", True, mark == "ok" and fresh, fresh)):
                    of[i] += add
    tuned = "tuned" in rows[0]
    return [f"{cleanup}: " + ", ".join(f"{feature} {ok}/{of}" + (f" ({fresh_ok}/{fresh_of} not tuned on)" if tuned else "")
                                       for feature, (ok, of, fresh_ok, fresh_of) in by.items())
            for cleanup, by in totals.items()]


def self_test():
    text = "picture,cleanup,tuned,eyes,mouth\na,old,yes,ok,no\nb,old,no,NO,\nc,old,,ok,ok\na,new,yes,ok,ok\n"
    assert count(io.StringIO(text)) == ["old: eyes 2/3 (1/2 not tuned on), mouth 1/2 (1/1 not tuned on)",
                                        "new: eyes 1/1 (0/0 not tuned on), mouth 1/1 (0/0 not tuned on)"], count(io.StringIO(text))
    assert count(io.StringIO("picture,cleanup,eyes\na,old,ok\n")) == ["old: eyes 1/1"]
    for bad in ("picture,cleanup,eyes\na,old,yes\n", "picture,cleanup,eyes\na,old,ok\na,old,ok\n",
                "picture,cleanup,eyes\na,old\n", "picture,eyes\na,ok\n"):
        try:
            count(io.StringIO(bad))
            raise AssertionError(f"counted {bad!r}")
        except SystemExit:
            pass
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--marks", type=Path)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not args.marks:
        p.error("--marks is required")
    else:
        with args.marks.open(newline="") as file:
            print(*count(file), sep="\n")
