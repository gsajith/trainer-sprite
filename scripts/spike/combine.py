# /// script
# requires-python = ">=3.11"
# ///
"""Put pictures of the same models from several runs in one folder, to mark and compare them together.

  uv run combine.py --into DIR --models a,b --run pairs=OLD --run pairs=OLDER --run mannequin=NEW
      copies raw/ and calls.jsonl of these models into DIR. The label before the = joins the model's
      name, so a picture of model a from OLD is a+pairs there and one from NEW is a+mannequin
  uv run combine.py --self-test

--into must lie outside any git repo. Names are without the maker. clean.py, results.py and sheets.py then work on DIR as on any run. Don't
give DIR to generate.py: its spend limit would count every run in it.
"""
import argparse, contextlib, io, json, re, shutil, tempfile
from pathlib import Path

from folders import outside_repo


def combine(into, models, runs):
    (into / "raw").mkdir(parents=True)  # a second run into the same folder would double its calls
    lines, copies = [], {}
    for label, run in runs:
        if not re.fullmatch(r"[a-z0-9-]+", label):
            raise SystemExit(f"bad label {label}")
        for call in map(json.loads, (run / "calls.jsonl").read_text().splitlines()):
            maker, _, model = call["model"].partition("/")
            if model not in models or call["type"] not in ("trainer", "overworld"):
                continue
            lines.append(call | {"model": f"{maker}/{model}+{label}"})
            name = "{photo}_{}_{type}_{try}.png"
            source, target = (run / "raw" / name.format(m, **call) for m in (model, f"{model}+{label}"))
            if source.exists() and copies.setdefault(target.name, source) != source:
                raise SystemExit(f"{target.name} is in {copies[target.name]} and {source}")
    for name, source in copies.items():
        shutil.copy2(source, into / "raw" / name)
    (into / "calls.jsonl").write_text("".join(json.dumps(line) + "\n" for line in lines))
    shutil.copy2(runs[-1][1] / "heads.csv", into)


def self_test():
    try:
        with contextlib.redirect_stderr(io.StringIO()) as said:
            p.parse_args(["--into", str(Path(__file__).parent / "new-run")])
        raise AssertionError("--into took a folder inside the repo")
    except SystemExit:
        assert "inside the git repo" in said.getvalue(), said.getvalue()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for run, models in {"old": "a b", "new": "a"}.items():
            (tmp / run / "raw").mkdir(parents=True)
            (tmp / run / "heads.csv").write_text(run)
            rows = [{"photo": "01", "type": "trainer", "model": f"x/{m}", "try": 1, "status": 200} for m in models.split()]
            for row in rows:
                (tmp / run / f"raw/01_{row['model'][2:]}_trainer_1.png").write_text(run)
            rows.append({"photo": "01", "type": "traits", "model": "x/a", "try": 1, "status": 200})
            (tmp / run / "calls.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
        combine(tmp / "both", ["a"], [("pairs", tmp / "old"), ("mannequin", tmp / "new")])
        assert {f.name: f.read_text() for f in (tmp / "both/raw").iterdir()} == {
            "01_a+pairs_trainer_1.png": "old", "01_a+mannequin_trainer_1.png": "new"}
        calls = [json.loads(line)["model"] for line in (tmp / "both/calls.jsonl").read_text().splitlines()]
        assert calls == ["x/a+pairs", "x/a+mannequin"] and (tmp / "both/heads.csv").read_text() == "new"
        for into, label in (("clash", "pairs"), ("both", "mannequin")):
            try:
                combine(tmp / into, ["a"], [("pairs", tmp / "old"), (label, tmp / "new")])
                raise AssertionError("two pictures under one name, or a folder filled twice")
            except (SystemExit, FileExistsError):
                pass
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--into", type=outside_repo)
    p.add_argument("--models", type=lambda v: v.split(","))
    p.add_argument("--run", action="append", default=[], help="LABEL=DIR")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.into and args.models and args.run):
        p.error("--into, --models and --run are required")
    else:
        combine(args.into, args.models, [(label, Path(run)) for label, _, run in (r.partition("=") for r in args.run)])
