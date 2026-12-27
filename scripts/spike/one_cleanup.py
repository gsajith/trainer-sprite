# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""One raw picture through the cleanup steps the /cleanup page has on (lib/cleanup.ts runs this). No model calls.

  uv run one_cleanup.py --raw FILE --type trainer --settings '{"background": true, ...}' --out DIR
      writes DIR/sprite.png and then DIR/found.json: what clean.py found, and which rules the sprite meets
  uv run one_cleanup.py --self-test
"""
import argparse, json, shutil, tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from clean import STEPS, clean, crop, drifting, overworld_figure, preset, shrink, trainer_figure, usable
from folders import outside_repo, refuses_repo
from key_tint import ready, without_key
from score import BLACK_SHARE, black_share, matching_pupils, on_ladder, skin_shades
from shade import COLORS, INK, LIT, beside, edge_sides

EYES = "eyes"  # marked by eye on a sheet, so never here


def rules(sprite, kind, settings, found):
    """Each rule of score.py: whether the sprite meets it, or None where this can't tell."""
    small, figure = settings["size"] != "none", crop(sprite)
    low, high = BLACK_SHARE[kind]
    said = {"height": found["right_height"], "proportions": found["right_ratio"], f"{COLORS} colors": found["colors"] <= COLORS,
            "outline": low <= black_share(figure) <= high if small else False, "skin shades": None}
    if kind == "trainer":
        return said | {"heads high": None, EYES: None}  # these start from a chin marked by eye
    if found.get("head"):
        said["skin shades"] = on_ladder(skin_shades(figure, found["head"], kind), kind)
        if found["fits"] and found["eyes"]:
            top = np.flatnonzero(sprite[..., 3].any(axis=1))[0]
            said["pupils"] = matching_pupils(sprite[top:], sprite.shape[1] // 2, found["eyes"])
    return said


def saved_result(raw):
    """What the Match tab saved beside its raw picture. Nothing for a picture from anywhere else."""
    file = raw.with_name(raw.name.removesuffix("-raw.png") + ".json")
    return json.loads(file.read_text()) if raw.name.endswith("-raw.png") and file.exists() else {}


def make(raw, kind, settings, out):
    """All of it or nothing: found.json comes last, so a run that was stopped leaves no result."""
    settings = usable(preset("full", kind) | settings, kind)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        source = ready(raw, saved_result(raw), Path(tmp)) if settings["background"] else raw
        _, found = clean(source, kind, Path(tmp), settings)
        made = Path(tmp, f"{raw.stem}.png")
        sprite = np.asarray(Image.open(made).convert("RGBA"))
        found["rules"] = rules(sprite, kind, settings, found)
        shutil.move(made, out / "sprite.png")
        part = Path(tmp, "found.json")
        part.write_text(json.dumps(found))
        part.replace(out / "found.json")
    return found


def self_test():
    refuses_repo(p, "--out")
    needs = {step["name"]: step.get("needs", []) for step in STEPS}
    with tempfile.TemporaryDirectory() as tmp:
        for kind, (cells, solid) in {"trainer": trainer_figure(72), "overworld": overworld_figure(40, 16)}.items():
            rng = np.random.default_rng(8)
            figure, mask = (drifting(part, 12, rng, kind == "overworld") for part in (cells, solid))
            raw = np.full((figure.shape[0] + 80, figure.shape[1] + 80, 3), (255, 0, 255), np.uint8)
            raw[40:-40, 40:-40][mask] = figure[mask]
            file = Path(tmp, f"01_model_{kind}_1.png")
            Image.fromarray(raw).save(file)
            off = preset("raw", kind)

            def run(*steps, size="grid", **others):
                """The sprite with these steps on, and what they need, cut to the figure."""
                on = set(steps) | {need for step in steps for need in needs[step] if "=" not in need}
                found = make(file, kind, off | {"size": size} | dict.fromkeys(on, True) | others, Path(tmp, "out"))
                assert json.loads(Path(tmp, "out/found.json").read_text()) == json.loads(json.dumps(found))
                return crop(np.asarray(Image.open(Path(tmp, "out/sprite.png")).convert("RGBA"))), found

            colors = lambda sprite: len(np.unique(sprite[sprite[..., 3] > 0], axis=0))
            untouched, _ = run(size="none")
            assert (untouched[..., :3] == raw).all() and untouched[..., 3].all(), (kind, "no steps, but not the raw picture")
            cut, _ = run("background", size="none")
            assert cut.shape[:2] == mask.shape and ((cut[..., 3] > 0) == mask).all(), (kind, "background")
            whole, _ = run()
            assert whole[..., 3].all() and whole.shape[0] > len(cells), (kind, "the grid without the background step")
            grid, _ = run("background")
            # Rows of one plain color leave no line to count.
            assert np.allclose(grid.shape[:2], cells.shape[:2], rtol=0.12), (kind, "grid", grid.shape)
            assert colors(run("background", "shades")[0]) <= 64 < colors(grid), (kind, "shades")
            for size in ("none", "grid", "average"):
                assert len(run("background", "resize", size=size, fewest=24, most=24)[0]) == 24, (kind, size, "resize")
            side = 80 if kind == "trainer" else 32
            for size in ("nearest", "average", "common"):
                small, found = run("background", size=size)
                assert max(small.shape[:2]) == side and found["fits"] and found["right_ratio"], (kind, size, small.shape)
                assert run("background", size=size, inside=False, rows=50)[0].shape[0] == 50, (kind, size)
            # Every color step runs on whatever the size step gives it.
            steps = [step["name"] for step in STEPS[[step["name"] for step in STEPS].index("merge"):]]
            for size in ("none", "nearest", "average", "common"):
                made, found = run("background", "shades", *steps, size=size)
                assert colors(made) <= 15 and made.shape[:2] == run("background", size=size)[0].shape[:2], (kind, size)
            assert run("background", "ratio")[1]["right_ratio"], (kind, "ratio")
            assert colors(run("background", "merge", distance=30)[0]) < colors(grid), (kind, "merge")
            assert colors(run("background", "limit", colors=6)[0]) <= 6, (kind, "limit")
            assert colors(run("background", "limit", "outline", "lit", colors=2)[0]) <= 2, (kind, "a limit the outline breaks")
            assert colors(run("background", "ladder")[0]) < colors(grid), (kind, "ladder")
            assert run("background", "skin")[0].shape == grid.shape, (kind, "skin")
            # Over 256 colors are cut to 256 first, so what a step leaves alone may move a little.
            kept = lambda sprite, where: (np.abs(sprite[where].astype(int) - grid[where]) < 25).all()
            edges = edge_sides(grid)
            edge = np.any(list(edges.values()), axis=0)
            black, _ = run("background", "outline")
            assert (black[edge][:, :3] == INK).all() and kept(black, ~edge), (kind, "outline")
            lit, _ = run("background", "lit")
            shadow = edges["right"] | edges["bottom"]
            assert kept(lit, shadow) and not kept(lit, edge & ~shadow), (kind, "lit")
            for steps, most in ((("lit",), 0), (("outline", "lit"), 0), *((("outline", "lit", "limit"), n) for n in (15, 10, 8, 6, 5, 4))):
                made, _ = run("background", "merge", *steps, distance=40, colors=most or 15)
                inside, lost = (made[..., 3] > 0) & ~edge, []
                for y, x in np.argwhere(np.any([edges[side] for side in LIT[kind]], axis=0) & ~shadow):
                    fill = beside(made, inside, y, x)
                    lost += [(y, x)] if fill is not None and (made[y, x, :3] == fill).all() else []
                assert not lost, (kind, steps, most, "a lit edge in the color of its fill", lost)
            if kind == "overworld":
                mirrored, found = run("background", "mirror")
                assert found["chin"] and found["eyes"], found
                assert mirrored.shape[1] % 2 == 0 and np.allclose(len(mirrored), len(cells), rtol=0.12), mirrored.shape
                head = run("background", "heads", "resize")[1]
                assert 1.6 <= round(head["figure"][1] / head["head"], 1) <= 2.1, head
                assert (run("background", "face")[0] != mirrored).any(), "face"

            # A step whose need is off is left out, whatever else is on.
            alone = make(file, kind, off | {"mirror": True, "heads": True, "face": True}, Path(tmp, "out"))
            assert alone["figure"] == [raw.shape[1], raw.shape[0]], alone
            every = {name: True if isinstance(value, bool) else value for name, value in off.items()} | {"size": "grid"}
            assert make(file, kind, every, Path(tmp, "out"))["colors"] <= 15, (kind, "every step")

            # A mark smaller than half a cell tints an average, and leaves the most common color alone.
            block = np.full((20, 20, 4), 255, np.uint8)
            block[..., :3] = 200
            block[8:12, 8:12, :3] = 0
            assert shrink(block, 1, 1, "average")[0, 0, 0] == 192 and shrink(block, 1, 1, "common")[0, 0, 0] == 200

            # The standard cleanup is what the script does unasked, and 72 drawn rows go to the fewest allowed.
            found = make(file, kind, preset("standard", kind), Path(tmp, "out"))
            assert found["fits"] and found["colors"] <= COLORS and found["right_height"] and found["right_ratio"], (kind, "standard", found)
            assert found["rules"][f"{preset('standard', kind)['colors']} colors"], (kind, "the limit isn't the rule's", found)
            assert kind == "overworld" or found["figure"][1] == 76, found

            # The presets are the script's modes.
            for name, settings in (("light", preset("light", kind)), ("full", preset("full", kind)), ("standard", None)):
                there = Path(tmp, f"{kind}-{name}")
                there.mkdir()
                clean(file, kind, there, settings)
                make(file, kind, preset(name, kind), Path(tmp, "out"))
                assert (there / file.name).read_bytes() == Path(tmp, "out/sprite.png").read_bytes(), (kind, name)

        # A picture on the local model's own shade of the key is cleaned as the Match tab does it, and only that one.
        pinker = raw.copy()
        pinker[(raw == (255, 0, 255)).all(axis=2)] = (243, 80, 188)
        drawn = Path(tmp, "20000101-raw.png")
        Image.fromarray(pinker).save(drawn)

        def sprite(picture, settings=preset("standard", "trainer")):
            make(picture, "trainer", settings, Path(tmp, "out"))
            return Path(tmp, "out/sprite.png").read_bytes()

        plain = Path(tmp, "plain.png")
        Image.fromarray(without_key(pinker)).save(plain)
        for way, same_as in (("J", None), ("K", plain)):
            Path(tmp, "20000101.json").write_text(json.dumps({"mode": "trainer", "way": way}))
            assert (sprite(drawn) == sprite(plain)) == (same_as == plain), way
        as_drawn = preset("raw", "trainer")  # with the background left on, nothing is taken out
        assert sprite(drawn, as_drawn) != sprite(plain, as_drawn)
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--type", choices=["trainer", "overworld"])
    p.add_argument("--settings", type=json.loads)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.raw and args.type and args.settings is not None and args.out):
        p.error("--raw, --type, --settings and --out are required")
    else:
        make(args.raw, args.type, args.settings, args.out)
