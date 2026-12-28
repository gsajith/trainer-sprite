# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy", "requests"]
# ///
"""Make the drawing step's requests with main's code and with this branch's from the same saved photos and trait lists, and
compare them byte for byte: the prompts, the pictures and the settings. Say "the requests are the same" only after this.
No model calls: a saved trait list stands in for the answer to the first request.

  uv run same_requests.py --folder DIR --photos DIR --lists DIR [--lists DIR] [--people 1 --people 2] [--ref origin/main] [--out DIR]
      --folder is the sprite folder, as load-drawing-pictures.py takes it. --photos holds the photos, named as generate.py
      wants them: 01-name.png. The photos of the dev server are found in the sprite folder.
      A list is any traits-*.json in or under --lists, with the photo's number or id for the *: one that generate.py or the
      dev server saved, or for a group the JSON the model replied, with its "people". A copy changed by hand does as well,
      with pink_or_purple_clothing true to get green, since nothing is drawn.
      Fetch first: --ref is what git has here. --out, a new or empty folder, keeps the requests in DIR/main and DIR/branch.
      They hold the photos, so it lies outside any repo
  uv run same_requests.py --self-test

Exits 1 when a request differs, and when it can't tell: a side fails to run, a list gets no picture request, a --lists folder
holds no list, or the lists for one, two, three or four people don't each cover both backgrounds, magenta and green. To compare
only some of these, name each with --people. The other lists are left out. The last line says what was compared.
"""
import sys

if __name__ == "__main__" and sys.argv[1:2] == ["--side"]:
    sys.path[0] = sys.argv[2]  # everything imported from here on is that side's, main's or this branch's

import argparse, base64, io, json, os, shutil, subprocess, tempfile
from collections import Counter
from pathlib import Path

from folders import new_folder, outside_repo, refuses_repo

HERE = Path(__file__).resolve().parent
KEYS = {(255, 0, 255): "magenta", (0, 255, 0): "green"}
COUNTS = (1, 2, 3, 4)  # the numbers of people a set has to hold


def found(photos, lists, folder):
    """The photo and the trait list of each case, by a name of its own."""
    cases, files = {}, set()
    for place in lists:
        if not (inside := set(place.rglob("traits-*.json"))):
            raise SystemExit(f"no traits-*.json in {place}")
        files |= inside
    for file in sorted(files):
        number = file.stem.removeprefix("traits-")
        photo = sorted(photos.glob(f"{number}[!0-9]*"))
        if (own := folder / "generated" / number / "photo.jpg").is_file():  # the dev server names a photo's folder and its lists alike
            photo.append(own)
        if len(photo) != 1:
            raise SystemExit(f"{file}: {len(photo)} photos are named {number}, and it needs one")
        cases[f"{len(cases) + 1:03}-{number}"] = str(photo[0].resolve()), str(file.resolve())
    return cases


def side(folder, cases, out):
    """Writes the two requests of each case, made by the draw.py on the path."""
    import draw
    import generate as g

    folder, out = Path(folder), Path(out)
    sheet = g.png_bytes(g.pair_sheet(folder / "examples/pairs/trainer", "trainer", g.SCALE["trainer", draw.MODEL]))
    grey = (folder / "style/mannequins-v2" / g.MANNEQUIN["trainer"]).read_bytes()
    for name, (photo, listed) in json.loads(Path(cases).read_text()).items():
        listed, sent = json.loads(Path(listed).read_text()), []

        def post(path, body):
            sent.append((path, body))
            return 200, {"choices": [{"message": {"content": json.dumps(listed)}, "finish_reason": "stop"}]}, 0

        g.post = post
        people = {"people": len(listed["people"])} if "people" in listed else {}
        draw.draw(draw.MODEL, Path(photo).read_bytes(), sheet, grey, **people)
        if [path for path, _ in sent] != ["/chat/completions", "/images/edits"]:
            raise SystemExit(f"{name}: no picture was asked for with this trait list")
        (out / f"{name}.json").write_text(json.dumps(sent, indent=1))


def made(scripts, folder, cases, out):
    """The requests of every case, as the scripts in that folder make them."""
    new_folder(out)
    with tempfile.TemporaryDirectory() as tmp:
        (listing := Path(tmp, "cases.json")).write_text(json.dumps(cases))
        # Without the provider's token, so a side that got round the stand-in couldn't pay for anything.
        env = {name: value for name, value in os.environ.items() if name != "AI_GATEWAY_TOKEN"} | {"PYTHONDONTWRITEBYTECODE": "1"}
        ran = subprocess.run([sys.executable, __file__, "--side", scripts, folder.resolve(), listing, out.resolve()], capture_output=True, text=True, env=env)
    if ran.returncode:
        raise SystemExit(f"the code in {scripts} failed to run:\n{ran.stderr}")
    requests = {file.stem: file.read_bytes() for file in out.glob("*.json")}
    if requests.keys() != cases.keys():
        raise SystemExit(f"the code in {scripts} made requests for {len(requests)} of {len(cases)} trait lists")
    return requests


def background(request):
    """The color around the grey figure, in the last picture a case sends."""
    from PIL import Image

    image = json.loads(request)[1][1]
    picture = Image.open(io.BytesIO(base64.b64decode(image["images"][-1]["image_url"].split(",")[1])))
    return KEYS[picture.getpixel((0, 0))]


def compare(old, new, folder, cases, out, counts=COUNTS):
    """What was the same for two script folders. Ends the run when a request differs, or when the cases don't cover these numbers of people."""
    listed = {name: json.loads(Path(file).read_text()) for name, (_, file) in cases.items()}
    people = {name: len(one["people"]) if "people" in one else 1 for name, one in listed.items()}
    cases = {name: case for name, case in cases.items() if people[name] in counts}
    main, branch = made(old, folder, cases, out / "main"), made(new, folder, cases, out / "branch")
    seen = Counter((people[name], background(main[name])) for name in cases)
    for count in counts:
        for key in KEYS.values():
            if not seen[count, key]:
                raise SystemExit(f"no trait list for {count} people gets a {key} background, so that would go untested")
    if apart := [f"{name}: {cases[name][1]}" for name in cases if main[name] != branch[name]]:
        raise SystemExit("\n".join([*apart, f"the requests differ for {len(apart)} of {len(cases)} trait lists"]))
    return "\n".join(f"{count} people: {seen[count, 'magenta']} trait lists on magenta, {seen[count, 'green']} on green" for count in counts)


def self_test():
    refuses_repo(p, "--out")
    from PIL import Image

    import generate as g
    import group

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        folder, photos, lists = tmp / "sprites", tmp / "photos", tmp / "lists"
        pairs, greys = folder / "examples/pairs/trainer", folder / "style/mannequins-v2"
        for path in (pairs, greys, photos, lists / "again"):
            path.mkdir(parents=True)
        grey = Image.new("RGBA", (80, 80))
        grey.paste((90, 90, 90, 255), (30, 2, 50, 78))
        grey.save(greys / g.MANNEQUIN["trainer"])
        for n in range(1, 7):
            Image.effect_noise((64, 96), 60).convert("RGB").save(pairs / f"pair-0{n}-x-photo.jpg")
            grey.save(pairs / f"pair-0{n}-x-sprite.png")
        for n in range(1, 5):
            Image.effect_noise((90, 120), 80).convert("RGB").save(photos / f"0{n}-made-up.png")
        one = dict.fromkeys(g.TRAITS, "none")
        person = dict.fromkeys(group.TRAITS, "none") | {"age": "adult", "standing": True, "on_shoulders": False}
        for count in COUNTS:  # a list per background, for the photo of that number
            traits = one if count == 1 else {"arrangement": "Side by side.", "people": [person] * count}
            for name, pink in ((f"traits-0{count}", False), (f"again/traits-0{count}", True)):
                (lists / f"{name}.json").write_text(json.dumps(traits | {"pink_or_purple_clothing": pink}))
        cases = found(photos, [lists, lists / "again"], folder)  # again/ comes first, so 001 to 004 are on green
        assert list(cases) == ["001-01", "002-02", "003-03", "004-04", "005-01", "006-02", "007-03", "008-04"], cases

        # A list of the dev server, whose photo lies in the sprite folder.
        (calls := folder / "generated/calls/2000-01-01").mkdir(parents=True), (own := folder / "generated/ab12").mkdir()
        shutil.copy(photos / "01-made-up.png", own / "photo.jpg")
        shutil.copy(lists / "traits-01.json", calls / "traits-ab12.json")
        assert found(photos, [calls], folder) == {"001-ab12": (str((own / "photo.jpg").resolve()), str((calls / "traits-ab12.json").resolve()))}

        def changed(name, file, change):
            shutil.copytree(HERE, tmp / name, ignore=shutil.ignore_patterns("__pycache__"))
            path = tmp / name / file
            text = path.read_text()
            assert change(text) != text, f"the text this test changes in {file} is gone"
            path.write_text(change(text))
            return tmp / name

        runs = iter(range(99))

        def ended(run):
            """The message a run ended with. A SystemExit with one exits 1."""
            try:
                run()
            except SystemExit as stop:
                return str(stop)
            raise AssertionError("ran through")

        def stopped(old, new, some=cases):
            return ended(lambda: compare(old, new, folder, some, tmp / f"run-{next(runs)}"))

        # The same code twice. One side looks for the provider's token too, and must not find it.
        os.environ["AI_GATEWAY_TOKEN"] = "not for a side"
        no_token = changed("no-token", "draw.py", lambda text: text + '\nassert "AI_GATEWAY_TOKEN" not in os.environ\n')
        said = compare(HERE, no_token, folder, cases, tmp / "same")
        assert said.splitlines() == [f"{count} people: 1 trait lists on magenta, 1 on green" for count in COUNTS], said

        # One word in a prompt: for one person, for groups, and in the first request.
        for file, word, names in (("trainer.v5", "Hair:", ("001", "005")), ("group.v1", "photo", ("002", "003", "004", "006", "007", "008")), ("traits.v3", "photo", ("001", "005"))):
            other = changed(file, f"prompts/{file}.txt", lambda text: text.replace(word, "Changed", 1))
            said = stopped(HERE, other)
            assert f"differ for {len(names)} of 8" in said and [line[:3] for line in said.splitlines()[:-1]] == list(names), said

        # A side that doesn't run is never the same, not even when neither does.
        broken = changed("broken", "draw.py", lambda text: text + "\nraise SystemExit(3)\n")
        for sides in ((HERE, broken), (broken, HERE), (broken, broken)):
            assert f"the code in {broken} failed to run" in stopped(*sides)
        quiet = changed("quiet", "draw.py", lambda text: text + "\nraise SystemExit(0)\n")
        assert "made requests for 0 of 8" in stopped(quiet, quiet)

        # Nor is a trait list that gets no picture.
        (odd := tmp / "odd").mkdir()
        (odd / "traits-02.json").write_text('{"hair": "red"}')
        assert "no picture was asked for" in stopped(HERE, HERE, found(photos, [odd], folder))

        # Each background has to be in the set, for each number of people.
        for left_out, count, key in (("001-01", 1, "green"), ("005-01", 1, "magenta"), ("003-03", 3, "green"), ("008-04", 4, "magenta")):
            said = stopped(HERE, HERE, {name: case for name, case in cases.items() if name != left_out})
            assert f"no trait list for {count} people gets a {key} background" in said, said
        # Unless the run is for other numbers. It leaves the rest out, so a changed group prompt doesn't stop it.
        said = compare(HERE, tmp / "group.v1", folder, cases, tmp / "single", (1,))
        assert said == "1 people: 1 trait lists on magenta, 1 on green", said
        assert "no traits-*.json in" in ended(lambda: found(photos, [lists, tmp / "mistyped"], folder))

        # An old run's requests are never compared again.
        assert "another --out" in ended(lambda: compare(HERE, HERE, folder, cases, tmp / "same"))
        (photos / "01-second.png").touch()
        assert "2 photos" in ended(lambda: found(photos, [lists], folder))
    print("ok")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--side"]:
        side(*sys.argv[3:])
        raise SystemExit
    p = argparse.ArgumentParser()
    p.add_argument("--folder", type=Path)
    p.add_argument("--photos", type=Path)
    p.add_argument("--lists", type=Path, action="append")
    p.add_argument("--people", type=int, action="append")
    p.add_argument("--ref", default="origin/main")
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if not (args.folder and args.photos and args.lists):
        p.error("--folder, --photos and --lists are required")
    cases = found(args.photos, args.lists, args.folder)
    from same_as_main import main_scripts

    with tempfile.TemporaryDirectory() as tmp:
        said = compare(main_scripts(args.ref, Path(tmp, "ref")), HERE, args.folder, cases, args.out or Path(tmp, "out"), args.people or COUNTS)
    print(f"{said}\nthe same as {args.ref} for all of these")
