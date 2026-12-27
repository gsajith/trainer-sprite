# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Run main's cleanup and this branch's on every saved raw picture, and list those whose pixels differ.
Say "unchanged" only after this. No model calls.

  uv run same_as_main.py --raw DIR [--raw DIR] [--ref origin/main] [--out DIR] [--jobs 3]
      with the standard, light and full presets. Takes the pictures in DIR itself and in every raw/
      or hard/ folder under it, in the hard/ beside it, and the *-raw.png the dev server saved, each
      content once. Fetch first: --ref is what git has here. --out, a new or empty folder, keeps the sprites in DIR/main/<preset> and DIR/branch/<preset>
      (lost_tint.py and lost_colors.py read them). --jobs runs that many of the 6 cleanups at once,
      two for each preset. 441 pictures took 8.5 minutes with 3 on a busy Mac. One cleanup already
      uses every core, so 31 pictures took as long with 3 as with 1: about half a minute
  uv run same_as_main.py --self-test
"""
import argparse, hashlib, io, json, os, re, shutil, subprocess, sys, tarfile, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from folders import new_folder, outside_repo, refuses_repo, with_hard

HERE = Path(__file__).resolve().parent
PRESETS = {"standard": [], "light": ["--light"], "full": ["--full"]}
# clean.py already uses every core, with a process each. More threads in each only wait for one another.
ONE_THREAD = {"OPENBLAS_NUM_THREADS": "1", "VECLIB_MAXIMUM_THREADS": "1"}
RUN_NAME = re.compile(r"[^_]+_[^_]+_(trainer|overworld)_[^_]+")  # photo_model_type_try, as clean.py reads it


def found(folders):
    """The raw pictures by the name to clean them under, and those whose sprite type nothing says."""
    pictures, unknown, contents = {}, [], set()
    for folder in with_hard(folders):
        files = set(folder.glob("*.png")) | set(folder.rglob("raw/*.png")) | set(folder.rglob("hard/*.png")) | set(folder.rglob("*-raw.png"))
        for file in sorted(files):
            name = file.stem
            if file.name.endswith("-raw.png"):  # the dev server's, with the type in the file beside it
                saved = file.with_name(file.name.removesuffix("-raw.png") + ".json")
                kind = json.loads(saved.read_text()).get("mode") if saved.exists() else None
                if kind not in ("trainer", "overworld"):
                    unknown.append(file)
                    continue
                name = f"{file.parent.name.replace('_', '-')}_own_{kind}_{name.removesuffix('-raw')}"
            if not RUN_NAME.fullmatch(name):
                continue  # a sheet or another picture that isn't a model's
            content = name.split("_")[-2], hashlib.sha256(file.read_bytes()).hexdigest()
            if content in contents:
                continue
            contents.add(content)
            # The folder it came from tells two drawings of one name apart.
            unique = f"{name}-{(file.parent.parent if file.parent.name in ('raw', 'hard') else file.parent).name.replace('_', '-')}"
            while unique in pictures:
                unique += "+"
            pictures[unique] = file
    return pictures, unknown


def main_scripts(ref, into):
    """The cleanup scripts as they are at ref."""
    top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=HERE, capture_output=True, text=True, check=True).stdout.strip()
    packed = subprocess.run(["git", "archive", ref, "scripts/spike"], cwd=top, capture_output=True)
    if packed.returncode:
        raise SystemExit(f"git has no {ref}: {packed.stderr.decode().strip()}")
    with tarfile.open(fileobj=io.BytesIO(packed.stdout)) as tar:
        tar.extractall(into, filter="data")
    return into / "scripts/spike"


def cleaned(scripts, raw, out, switches):
    """The sprites of every picture in raw, by the clean.py in scripts with these switches."""
    # clean.py also exits 1 for a sprite that misses a limit, so checks.json says whether it ran through.
    ran = subprocess.run([sys.executable, scripts / "clean.py", "--raw", raw, "--out", out, *switches],
                         capture_output=True, text=True, env=os.environ | ONE_THREAD | {"PYTHONDONTWRITEBYTECODE": "1"})
    if not (out / "checks.json").exists():
        raise SystemExit(f"{scripts / 'clean.py'} failed with {' '.join(switches) or 'the standard steps'}:\n{ran.stderr}")


def differing(one, other):
    """What differs between two sprites, or "" when every pixel is the same. The color under a clear pixel doesn't count."""
    a, b = (np.array(Image.open(path).convert("RGBA")) for path in (one, other))
    if a.shape != b.shape:
        return f"{a.shape[1]}x{a.shape[0]} on main, {b.shape[1]}x{b.shape[0]} here"
    a[a[..., 3] == 0], b[b[..., 3] == 0] = 0, 0
    count = int((a != b).any(axis=2).sum())
    return f"{count} pixels" if count else ""


def compare(old, new, pictures, out, jobs=1):
    """A line per picture and preset whose sprite differs between the two script folders. old and new hold clean.py."""
    new_folder(out)
    lines = []
    with tempfile.TemporaryDirectory() as raw:
        for name, file in pictures.items():
            shutil.copy(file, Path(raw, f"{name}.png"))
        runs = [(scripts, Path(raw), out / side / preset, PRESETS[preset]) for preset in PRESETS for side, scripts in (("main", old), ("branch", new))]
        with ThreadPoolExecutor(jobs) as pool:
            list(pool.map(lambda run: cleaned(*run), runs))
        for preset in PRESETS:
            sprites = [out / side / preset for side in ("main", "branch")]
            for name, file in pictures.items():
                if apart := differing(*(folder / f"{name}.png" for folder in sprites)):
                    lines.append(f"{file} ({preset}): {apart}")
    return lines


def self_test():
    refuses_repo(p, "--out")
    from clean import drifting, overworld_figure, trainer_figure

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        saved, own = tmp / "saved/run/raw", tmp / "saved/generated/abc"
        saved.mkdir(parents=True), own.mkdir(parents=True)
        rng = np.random.default_rng(8)
        for file, kind, (cells, solid) in ((saved / "01_model_trainer_1.png", "trainer", trainer_figure(72)),
                                           (own / "20000101-raw.png", "overworld", overworld_figure(40, 16))):
            figure, mask = (drifting(part, 12, rng, kind == "overworld") for part in (cells, solid))
            raw = np.full((figure.shape[0] + 80, figure.shape[1] + 80, 3), (255, 0, 255), np.uint8)
            raw[40:-40, 40:-40][mask] = figure[mask]
            Image.fromarray(raw).save(file)
        (own / "20000101.json").write_text('{"mode": "overworld"}')
        shutil.copy(saved / "01_model_trainer_1.png", saved / "01_copy_trainer_1.png")  # the same content again
        shutil.copy(saved / "01_model_trainer_1.png", own / "20000102-raw.png")  # nothing says its type
        Image.new("RGB", (8, 8)).save(saved / "sheet.png")
        pictures, unknown = found([tmp / "saved"])
        hard = tmp / "saved/run/hard"  # is found beside raw/, and under a folder over both
        hard.mkdir()
        Image.fromarray(255 - np.asarray(Image.open(saved / "01_model_trainer_1.png"))).save(hard / "02_model_trainer_1.png")
        for folder in (saved, tmp / "saved/run"):
            assert sorted(found([folder])[0]) == ["01_copy_trainer_1-run", "02_model_trainer_1-run"], found([folder])
        shutil.rmtree(hard)
        assert list(pictures) == ["abc_own_overworld_20000101-abc", "01_copy_trainer_1-run"], pictures
        assert unknown == [own / "20000102-raw.png"], unknown

        changed = tmp / "changed"
        shutil.copytree(HERE, changed, ignore=shutil.ignore_patterns("__pycache__"))
        code = (changed / "clean.py").read_text()
        line = "    file, colors = "
        assert code.count(line) == 1, "the line this test changes has moved"
        (changed / "clean.py").write_text(code.replace(line, "    sprite[sprite.shape[0] // 2] = 0\n" + line))
        assert compare(HERE, HERE, pictures, tmp / "out") == []
        try:
            compare(HERE, changed, pictures, own)
            raise AssertionError("wrote into a folder of raw pictures")
        except SystemExit as stopped:
            assert "another --out" in str(stopped) and not (own / "main").exists(), stopped
        lines = compare(HERE, changed, pictures, tmp / "again", jobs=3)
        assert len(lines) == len(pictures) * len(PRESETS) and all(line.endswith("pixels") for line in lines), lines
        assert (main_scripts("HEAD", tmp / "head") / "clean.py").is_file()
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, action="append")
    p.add_argument("--ref", default="origin/main")
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--jobs", type=int, default=1)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if not args.raw:
        p.error("--raw is required")
    pictures, unknown = found(args.raw)
    if not pictures:
        p.error("no raw pictures under --raw")
    for file in unknown:
        print(f"left out, no sprite type saved: {file}")
    with tempfile.TemporaryDirectory() as tmp:
        out = args.out or Path(tmp, "out")
        lines = compare(main_scripts(args.ref, Path(tmp, "ref")), HERE, pictures, out, args.jobs)
    print(*lines, sep="\n")
    differ = len({line.rsplit(" (", 1)[0] for line in lines})
    print(f"{differ} of {len(pictures)} pictures differ from {args.ref}" if differ else f"all {len(pictures)} pictures are the same as {args.ref}")
