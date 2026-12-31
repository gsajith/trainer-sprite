# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Two ways to tell the image model more about a person, against the sprites saved from today's prompt (issue #324).

  uv run trait_list.py --out DIR --step prepare [--replay]
      asks for the better trait lists (paid), measures the colors of the photos, and writes DIR/requests/<id>@<way>/
  uv run trait_list.py --out DIR --step draw [--replay]
      one drawing per photo and way (paid). --replay reads the saved replies again and calls nothing
  uv run trait_list.py --out DIR --step sheet
      finishes every drawing and writes sheet.png with today's sprite and the two ways as A, B and C, in a random order per photo
  uv run trait_list.py --out DIR --step numbers
      opens the key once DIR/verdicts.json has every photo, and writes numbers.json and results.md
  uv run trait_list.py --self-test

"better" is a trait list that names colors better and adds sleeves, lengths and what is open or tucked in. "colors" is today's list and
the main colors measured in the photo. Everything else that is sent, the pictures too, is what today's sprite was drawn from.

DIR/people.json lists the photos: id, photo, cutout (from cut_out.swift), sprite (today's), request (what it was drawn from), and parts:
{name: {"kind": "hair", "skin" or "clothes", "boxes": [[left, top, right, bottom], ...]}}, in percent of the photo. Paths are from DIR.
DIR/sprite-parts.json has the same parts of each sprite by its letter, {id: {"A": {name: boxes}}}, in sprite pixels. A part that a sprite
doesn't show is left out. DIR/verdicts.json is {id: "B>A=C"}, best first. "B" alone says
that B is the best, and leaves the order of the other two unknown. Write both files before you open key.json.

Paid with AI_GATEWAY_TOKEN. Calls, limits and the log are candidate.py's: a call is written down before it is sent, and none is sent twice.
"""
import argparse, colorsys, contextlib, io, json, random, re, tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

import candidate as c
import generate as g
from folders import outside_repo, refuses_repo

c.MOST_USD = 1.00  # for all paid calls in DIR
WAYS = ("better", "colors")
NAMES = ("today", *WAYS)
MORE = ("sleeves", "lengths", "open_or_tucked")
BLOCK = re.compile(r"Keep these traits of the person:\n(?:- .*\n)+")

# The rule, fixed before the run
PICKED = 4  # photos on which the owner ranks a way above today's sprite
DULLER = 0.05  # how far its mean saturation may be below today's

OUTLINE = 0.15  # a pixel darker than this is outline or black, where saturation says nothing
NO_HUE = 0.08  # a color with less than this between its largest and smallest channel is grey, black or white


def people(out):
    return json.loads((out / "people.json").read_text())


# What is sent

def better_list(out, one, free):
    """The better trait list, asked for once. None when there is no reply that can be read."""
    if not free and (call := c.start(out, "traits", one["id"], g.VISION_MODEL, g.MOST_PER_TRAITS_CALL)):
        text = (g.HERE / "prompts/traits.better.txt").read_text()
        status, data, seconds = g.chat(g.VISION_MODEL, text, g.shrink(out / one["photo"]), max_tokens=g.LONGEST_REPLY)
        c.end(out, call, "traits", one["id"], g.VISION_MODEL, g.MOST_PER_TRAITS_CALL, status, seconds, g.find_cost(data))
        c.keep(out, "traits", one["id"], data)
    try:
        said = g.object_in(g.text_of(json.loads((out / f"replies/traits/{one['id']}.json").read_text())))
        return {name: g.written(said[name], g.LONGEST_TRAIT)[0] for name in (*g.TRAITS, *MORE)}
    except (OSError, KeyError, TypeError, ValueError, IndexError) as why:
        print(f"{one['id']}: no better list, {type(why).__name__}")


def main_color(pixels):
    """The median of each channel. A small print, a seam or a deep fold doesn't move it, as long as the cloth is more than half."""
    return tuple(int(v) for v in np.median(np.asarray(pixels).reshape(-1, 3), axis=0))


def photo_colors(out, one):
    """The main color of each part, from the photo's pixels that are on the person."""
    photo = np.asarray(Image.open(out / one["photo"]).convert("RGB"))
    person = np.asarray(Image.open(out / one["cutout"]).convert("RGBA"))[..., 3] > 250
    assert person.shape == photo.shape[:2], f"{one['id']}: the cutout has another size"
    tall, wide = person.shape
    found = {}
    for name, part in one["parts"].items():
        mask = np.zeros_like(person)
        for left, top, right, bottom in part["boxes"]:
            mask[round(top * tall / 100):round(bottom * tall / 100), round(left * wide / 100):round(right * wide / 100)] = True
        found[name] = main_color(photo[mask & person])
    return found


def with_block(prompt, block):
    """The prompt of today's sprite with another list of traits."""
    assert len(BLOCK.findall(prompt)) == 1, "the prompt has no list of traits"
    return BLOCK.sub(lambda _: block.strip() + "\n", prompt)


def filled(name, **values):
    return re.sub(r"\{(\w+)\}", lambda m: values[m[1]], (g.HERE / f"prompts/trainer-{name}.txt").read_text())


def prepare(out, free=False):
    listed = []
    for one in people(out):
        sent = json.loads((out / one["request"]).read_text())
        today = BLOCK.search(sent["prompt"])[0].strip()
        colors = photo_colors(out, one)
        blocks = {"colors": filled("colors", list=today, colors="\n".join(f"- {name}: #{'%02X%02X%02X' % color}" for name, color in colors.items()))}
        if traits := better_list(out, one, free):
            blocks["better"] = filled("better", traits="\n".join(f"- {name.replace('_', ' ').capitalize()}: {value}" for name, value in traits.items()))
        for way in WAYS:
            listed.append({"id": f"{one['id']}@{way}", "people": 1})
            path = out / "requests" / listed[-1]["id"] / "request.json"
            if way not in blocks:
                continue
            text = json.dumps(sent | {"prompt": with_block(sent["prompt"], blocks[way])})
            if path.exists() and path.read_text() != text and any(row["who"] == "current" for row in c.log(out)):
                raise c.Stop(f"CHANGED: {path} isn't what the drawings of this run are made from")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
    (out / "photos.json").write_text(json.dumps(listed, indent=1))
    print(f"{len(list((out / 'requests').glob('*/request.json')))} requests, ${c.spent(c.log(out)):.4f} spent")


# The hidden sheet

TIMES, PHOTO = 8, (640, 640)


def sprite_of(out, one, name):
    return out / (one["sprite"] if name == "today" else f"sprites/current/{one['id']}@{name}.png")


def sheet(out):
    checks = [c.check(out, "current", one) for one in c.photos(out)]
    (out / "checks.json").write_text(json.dumps(checks, indent=1))
    path = out / "key.json"
    if not path.exists():  # a second sheet keeps the order of the first
        path.write_text(json.dumps({one["id"]: random.SystemRandom().sample(NAMES, 3) for one in people(out)}, indent=1))
    key, font = json.loads(path.read_text()), ImageFont.load_default(28)
    side, rows = 80 * TIMES, []
    for n, one in enumerate(people(out), 1):
        row = Image.new("RGB", (PHOTO[0] + 3 * (side + 10), side + 50), "white")
        pen = ImageDraw.Draw(row)
        pen.text((8, 8), f"{n}. {one['id']}", fill="black", font=font)
        photo = ImageOps.contain(Image.open(out / one["photo"]).convert("RGB"), PHOTO)
        row.paste(photo, ((PHOTO[0] - photo.width) // 2, 45))
        for at, name in enumerate(key[one["id"]]):
            left, file = PHOTO[0] + 10 + at * (side + 10), sprite_of(out, one, name)
            pen.text((left + 8, 8), "ABC"[at], fill="black", font=font)
            row.paste((225, 228, 232), (left, 45, left + side, 45 + side))
            if file.exists():
                sprite = Image.open(file).convert("RGBA").resize((side, side), Image.Resampling.NEAREST)
                row.paste(sprite, (left, 45), sprite)
            else:
                pen.text((left + 200, 300), "no sprite", fill="black", font=font)
        rows.append(row)
    page = Image.new("RGB", (rows[0].width, sum(row.height for row in rows)), "white")
    for n, row in enumerate(rows):
        page.paste(row, (0, n * row.height))
    page.save(out / "sheet.png")
    print("sheet.png. Write sprite-parts.json and verdicts.json before you open key.json")


# The numbers

def hsv(color):
    return colorsys.rgb_to_hsv(*(v / 255 for v in color[:3]))


def hue_apart(one, other):
    """Degrees between two hues, 0 to 180. None when the first has no hue, and "grey" when only the second has none."""
    if (max(one) - min(one)) / 255 < NO_HUE:
        return None
    if (max(other) - min(other)) / 255 < NO_HUE:
        return "grey"
    apart = abs(hsv(one)[0] - hsv(other)[0]) * 360
    return round(min(apart, 360 - apart), 1)


def vivid(pixels):
    """Mean saturation and brightness, 0 to 1, without the outline. None when nothing else is there."""
    values = np.array([hsv(pixel) for pixel in np.asarray(pixels).reshape(-1, 3)]).reshape(-1, 3)
    values = values[values[:, 2] >= OUTLINE]
    return tuple(float(v) for v in values[:, 1:].mean(axis=0)) if len(values) else None


def measure(sprite, boxes):
    """Of each part of a sprite its main color, and its saturation and brightness. Then those two of the whole figure, which needs no boxes."""
    cells = np.asarray(Image.open(sprite).convert("RGBA"))
    parts = {}
    for name, listed in boxes.items():
        mask = np.zeros(cells.shape[:2], bool)
        for left, top, right, bottom in listed:
            mask[top:bottom, left:right] = True
        pixels = cells[mask & (cells[..., 3] > 0)][:, :3]
        parts[name] = {"color": main_color(pixels), "vivid": vivid(pixels)}
    return parts, vivid(cells[cells[..., 3] > 0][:, :3])


def above(ranking, letter, other):
    """Whether one letter stands before the other in a ranking such as "B>A=C". None when the ranking names neither, as "B" does for A and C."""
    places = {name: n for n, group in enumerate(ranking.split(">")) for name in group.split("=")}
    assert set(places) <= set("ABC"), f"not a ranking: {ranking}"
    return None if letter not in places and other not in places else places.get(letter, 9) < places.get(other, 9)


def numbers(out):
    listed = people(out)
    verdicts, boxes = (json.loads((out / name).read_text()) if (out / name).exists() else {} for name in ("verdicts.json", "sprite-parts.json"))
    if missing := [one["id"] for one in listed if one["id"] not in verdicts or one["id"] not in boxes]:
        raise c.Stop(f"The key stays closed: no ranking or no parts yet for {', '.join(missing)}")
    key, rows = json.loads((out / "key.json").read_text()), []
    for one in listed:
        letter = dict(zip(key[one["id"]], "ABC"))
        measured = {name: measure(sprite_of(out, one, name), boxes[one["id"]][letter[name]]) for name in NAMES if sprite_of(out, one, name).exists()}
        photo = photo_colors(out, one)
        clothes = [name for name, part in one["parts"].items() if part["kind"] == "clothes"
                   and all(parts.get(name, {}).get("vivid") for parts, _ in measured.values())]  # the same pieces for all, each counted once
        row = {"photo": one["id"], "ranking": verdicts[one["id"]], "photo colors": photo, "clothes": clothes}
        for name, (parts, whole) in measured.items():
            row[name] = {"saturation": np.mean([parts[piece]["vivid"][0] for piece in clothes]), "brightness": np.mean([parts[piece]["vivid"][1] for piece in clothes]),
                         "whole": whole, "colors": {part: seen["color"] for part, seen in parts.items()},
                         "hue": {part: hue_apart(photo[part], seen["color"]) for part, seen in parts.items()},
                         "better": above(verdicts[one["id"]], letter[name], letter["today"]), "worse": above(verdicts[one["id"]], letter["today"], letter[name])}
        rows.append(row)
    (out / "numbers.json").write_text(json.dumps(rows, indent=1))
    text = table(rows)
    (out / "results.md").write_text(text)
    print(text)


def verdict(better, unknown, saturation, today):
    """The rule on one way. Photos with an unknown order are not counted, but they can leave the answer open."""
    if saturation < today * (1 - DULLER) or better + unknown < PICKED:
        return "fails"
    return "passes" if better >= PICKED else "not shown to pass"


def table(rows):
    def mean(name, get):
        values = [get(row[name]) for row in rows if name in row]
        return float(np.mean(values)) if values else 0.0

    def hues(name):
        return [apart for row in rows if name in row for apart in row[name]["hue"].values() if apart is not None]

    lines = ["| | Today | Better list | Colors from the photo |", "| --- | --- | --- | --- |"]

    def line(title, get):
        lines.append(f"| {title} | " + " | ".join(get(name) for name in NAMES) + " |")

    def ranked(name, way, value):
        return sum(row.get(name, {}).get(way) is value for row in rows)

    line("Ranked above today's", lambda name: "" if name == "today" else str(ranked(name, "better", True)))
    line("Ranked below today's", lambda name: "" if name == "today" else str(ranked(name, "worse", True)))
    line("Order against today's unknown", lambda name: "" if name == "today" else str(ranked(name, "better", None)))
    line("Mean saturation of the clothes", lambda name: f"{mean(name, lambda row: row['saturation']):.3f}")
    line("Mean brightness of the clothes", lambda name: f"{mean(name, lambda row: row['brightness']):.3f}")
    line("Mean saturation of the whole figure", lambda name: f"{mean(name, lambda row: row['whole'][0]):.3f}")
    line("Mean brightness of the whole figure", lambda name: f"{mean(name, lambda row: row['whole'][1]):.3f}")
    line("Hue from the photo, median degrees", lambda name: f"{np.median([apart for apart in hues(name) if apart != 'grey'] or [0]):.1f}")
    line("Parts drawn grey that have a hue in the photo", lambda name: f"{hues(name).count('grey')} of {len(hues(name))}")
    today = mean("today", lambda row: row["saturation"])
    lines.append("")
    for name in WAYS:
        better, unknown, saturation = ranked(name, "better", True), ranked(name, "better", None), mean(name, lambda row: row["saturation"])
        lines.append(f"{name}: {verdict(better, unknown, saturation, today)}. Above today's on {better} of {len(rows)}, unknown on {unknown}, saturation {saturation / today - 1:+.1%}.")
    lines += ["", "| Photo | Part | Photo | " + " | ".join(NAMES) + " |", "| --- | --- | --- | --- | --- | --- |"]
    for row in rows:
        for part, color in row["photo colors"].items():
            cells = [f"#{'%02X%02X%02X' % tuple(row[name]['colors'][part])} ({row[name]['hue'][part]})" if part in row.get(name, {}).get("colors", {}) else "not shown" for name in NAMES]
            lines.append(f"| {row['photo']} | {part} | #{'%02X%02X%02X' % tuple(color)} | " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"


# Self-test

def self_test():
    refuses_repo(p, "--out")
    assert above("B>A=C", "B", "A") and not above("B>A=C", "A", "C") and not above("B>A=C", "C", "A")
    assert above("B", "B", "A") and above("B", "A", "B") is False and above("B", "A", "C") is None, "a best alone says too much or too little"
    assert hue_apart((200, 20, 20), (200, 20, 40)) < 10 and hue_apart((250, 0, 10), (250, 10, 0)) < 10, "hues don't wrap around"
    assert hue_apart((90, 90, 92), (200, 0, 0)) is None and hue_apart((0, 90, 120), (90, 90, 92)) == "grey"
    assert vivid([(5, 5, 9), (200, 100, 100)]) == vivid([(200, 100, 100)]) and vivid([(5, 5, 9)]) is None, "the outline counts"
    noise = np.random.default_rng(1).normal(0, 4, (900, 3))
    assert np.abs(np.array(main_color(np.concatenate([(30, 90, 110) + noise, (240, 240, 240) + noise[:400]]))) - (30, 90, 110)).max() < 4, "a print mixes with the cloth"
    # Both halves of the rule, on each side, and with photos whose order is unknown
    assert [verdict(*case, 0.4) for case in ((4, 0, 0.381), (3, 0, 0.5), (6, 0, 0.379), (2, 2, 0.5), (2, 1, 0.5), (2, 2, 0.379))] == [
        "passes", "fails", "fails", "not shown to pass", "fails", "fails"]

    lists = dict.fromkeys((*g.TRAITS, *MORE), "green") | {"sleeves": "to the elbow"}
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        photo = Image.new("RGB", (100, 100), (250, 0, 0))  # red behind a teal person
        photo.paste((0, 110, 120), (30, 0, 70, 100))
        photo.save(out / "photo.png")
        cutout = Image.new("RGBA", (100, 100))
        cutout.paste((0, 110, 120, 255), (30, 0, 70, 100))
        cutout.save(out / "cutout.png")
        Image.new("RGBA", (80, 80), (100, 90, 90, 255)).save(out / "sprite.png")
        prompt = "Start.\n\nKeep these traits of the person:\n- Hair: red\n- Top: grey coat\n\nView:\n- One person.\n"
        (out / "request.json").write_text(json.dumps({"prompt": prompt, "pictures": ["data:1", "data:2"], "size": "1024x1024"}))
        parts = {"Coat": {"kind": "clothes", "boxes": [[0, 0, 60, 100]]}}
        listed = [{"id": f"p{n}", "photo": "photo.png", "cutout": "cutout.png", "sprite": "sprite.png", "request": "request.json", "parts": parts} for n in range(2)]
        (out / "people.json").write_text(json.dumps(listed))
        with c.faked(traits=json.dumps(lists)) as fake:
            prepare(out)
            assert len(fake.sent) == 2 and "daylight" in fake.sent[0][1]["messages"][0]["content"][0]["text"], "not the better list's prompt"
            sent = {way: json.loads((out / f"requests/p0@{way}/request.json").read_text()) for way in WAYS}
            for way, body in sent.items():
                assert body["pictures"] == ["data:1", "data:2"] and body["prompt"].startswith("Start.\n\nKeep these") and body["prompt"].endswith("\n\nView:\n- One person.\n"), (way, body)
                assert "{" not in body["prompt"]
            assert "- Sleeves: to the elbow\n" in sent["better"]["prompt"] and "grey coat" not in sent["better"]["prompt"] and "more playful" in sent["better"]["prompt"]
            assert "- Top: grey coat\n" in sent["colors"]["prompt"] and "- Coat: #006E78\n" in sent["colors"]["prompt"], ("the background was measured", sent["colors"]["prompt"])
            fake.sent.clear()
            c.draw(out, "current")
            assert len(fake.sent) == 4, len(fake.sent)
            fake.sent.clear()
            prepare(out)
            c.draw(out, "current")
            c.draw(out, "current", free=True)
            assert not fake.sent, "something was paid for twice"
            (out / "request.json").write_text((out / "request.json").read_text().replace("Start", "Other"))
            c.stops(lambda: prepare(out), "CHANGED")
            # A call that could pass the limit isn't sent
            with (out / "calls.jsonl").open("a") as file:
                file.write(json.dumps({"event": "start", "call": "x", "who": "current", "photo": "x", "most": 0.65}) + "\n")
            c.stops(lambda: c.start(out, "current", "new", c.CURRENT, 0.1), "$1.00")
            assert c.start(out, "current", "new", c.CURRENT, 0.01), "the limit stops too early"

        with contextlib.redirect_stdout(io.StringIO()) as said:
            sheet(out)
            key = (out / "key.json").read_text()
            sheet(out)
            assert (out / "key.json").read_text() == key, "a second sheet has another order"
            c.stops(lambda: numbers(out), "stays closed")
            (out / "key.json").write_text(json.dumps({"p0": ["colors", "today", "better"], "p1": ["today", "better", "colors"]}))
            (out / "verdicts.json").write_text(json.dumps({"p0": "A>B>C", "p1": "C"}))
            (out / "sprite-parts.json").write_text(json.dumps({one: {letter: {"Coat": [[30, 30, 50, 60]]} for letter in "ABC"} for one in ("p0", "p1")}))
            numbers(out)
        text = said.getvalue()
        assert "| Ranked above today's |  | 0 | 2 |" in text and "| Ranked below today's |  | 1 | 0 |" in text and "| Order against today's unknown |  | 1 | 0 |" in text, text
        assert "| Mean saturation of the clothes | 0.100 |" in text and "1 of 1" not in text and "| 2 of 2 |" in text, text
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--step", choices=("prepare", "draw", "sheet", "numbers"))
    p.add_argument("--replay", action="store_true")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not args.out or not args.step:
        p.error("--out and --step are required")
    else:
        try:
            if args.step == "prepare":
                prepare(args.out, args.replay)
            elif args.step == "draw":
                c.draw(args.out, "current", free=args.replay)
                print(f"${c.spent(c.log(args.out)):.4f} spent")
            else:
                {"sheet": sheet, "numbers": numbers}[args.step](args.out)
        except c.Stop as stop:
            raise SystemExit(str(stop))
