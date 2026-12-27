"""Checks for the measuring and the mannequins, on small sprites drawn here. Run by measure.py --self-test."""
import numpy as np

import build
import measure as m
import sprites as s

CLEAR, BLACK, HAIR, SKIN = (0, 0, 0, 0), (0, 0, 0, 255), (110, 65, 35, 255), (248, 208, 184, 255)
TAN, WHITE, SHIRT, FOLD = (208, 152, 112, 255), (248, 248, 248, 255), (60, 110, 200, 255), (42, 77, 140, 255)
NECK = (120, 72, 48, 255)
PAINT = {".": CLEAR, "#": BLACK, "h": HAIR, "s": SKIN, "t": TAN, "w": WHITE, "b": SHIRT, "d": FOLD, "n": NECK}

# 26 rows: eyes on rows 10 and 11, mouth on the chin row 13, neck on row 14.
PERSON = """
.....########.....
...##hhhhhhhh##...
..#hhhhhhhhhhhh#..
.#hhhhhhhhhhhhhh#.
.#hhhhhhhhhhhhhh#.
#hhhhhhhhhhhhhhhh#
#hhhhhhhhhhhhhhhh#
#hhhhhhhhhhhhhhhh#
#hhhsssssssssshhh#
.#hssssssssssssh#.
..#ssw#ssss#wss#..
..#ssw#ssss#wss#..
...#ssssssssss#...
....#tssttsst#....
....###nnnn###....
..##bbbbbbbbbb##..
.#bbbbbbbbbbbbbb#.
.#bb#bbbbbbbb#bb#.
#ss##dddddddd##ss#
#ss#.dddddddd.#ss#
.##.#bbbbbbbb#.##.
....#bbbbbbbb#....
....#bbb##bbb#....
....#bb#..#bb#....
....#bb#..#bb#....
.....##....##.....
"""


def draw(text):
    return np.array([[PAINT[c] for c in row] for row in text.split()], np.uint8)


def trainer(rng, chin, height=74):
    """A trainer with a face, a mouth, a narrow neck, two legs and a raised hand level with the head."""
    out = np.zeros((height, 40, 4), np.uint8)
    out[:chin - 6, 11:29] = HAIR
    out[4:chin + 2, 11:29] = np.where(rng.random((chin - 2, 18, 1)) < 0.03, FOLD, HAIR)
    out[chin - 9:chin - 1, 13:27] = SKIN
    out[chin - 7:chin - 5, [16, 23]] = BLACK
    out[chin - 7:chin - 5, [15, 24]] = WHITE
    out[chin - 1, 14:26], out[chin, 16:24] = SKIN, TAN
    out[chin, 11:16] = out[chin, 24:29] = out[chin + 1, 11:29] = BLACK
    out[chin + 1, 18:22] = NECK
    out[chin + 2:, 10:30] = SHIRT
    out[height // 2:, 16:24] = 0
    out[chin - 6:chin, 1:6] = SKIN
    return out


def share_black(sprite):
    """Black share of the edge, counted pixel by pixel."""
    solid = np.pad(sprite[..., 3] > 0, 1)
    edge = [sprite[y, x, :3].max() == 0 for y in range(len(sprite)) for x in range(sprite.shape[1]) if solid[y + 1, x + 1]
            and not (solid[y, x + 1] and solid[y + 2, x + 1] and solid[y + 1, x] and solid[y + 1, x + 2])]
    return round(sum(edge) / len(edge), 3)


def run():
    person = draw(PERSON)

    # A strip of the next cell's background goes. A detached item inside the cell stays.
    cell = np.zeros((60, 60, 4), np.uint8)
    cell[10:36, 10:28] = person
    cell[:, 55:] = SHIRT
    cell[12:14, 40:44] = TAN
    assert s.figure(cell).shape == (26, 34, 4), s.figure(cell).shape

    assert s.centre(person) == (8, 9)
    assert s.overworld_chin(person) == 13
    shirtless = np.where((person == SHIRT).all(axis=-1, keepdims=True), np.array(SKIN, np.uint8), person)
    assert s.overworld_chin(shirtless) == 13, "ran on into bare shoulders"
    masked = person.copy()
    masked[12:14][(masked[12:14] == SKIN).all(axis=-1) | (masked[12:14] == TAN).all(axis=-1)] = SHIRT
    assert abs(s.overworld_chin(masked) - 13) <= 1, "no chin above a mask"

    face = {"rows": 2, "lowest row above chin": 2, "gap": 4, "pupil width": 1, "white": True}
    assert m.eye(person, 13) == face, m.eye(person, 13)
    assert m.mouth(person, 13, face) == (0, 2, True)
    fringe = person.copy()
    fringe[10, 8] = HAIR
    assert m.eye(fringe, 13) == face, "a fringe between the eyes hid a row"
    closed = person.copy()
    closed[10:12, 3:15] = SKIN
    closed[11, [5, 6, 11, 12]] = BLACK
    dash = {"rows": 1, "lowest row above chin": 2, "gap": 4, "pupil width": 2, "white": False}
    assert m.eye(closed, 13) == dash, m.eye(closed, 13)
    closed[11] = person[12]
    assert m.eye(closed, 13) is None

    # Two shades of blue, light to dark, with black and the skin beside them left out.
    assert m.shades(person[15:22].reshape(-1, 4)) == [123, 86], m.shades(person[15:22].reshape(-1, 4))
    coat = np.array([(120, 120, 120, 255)] * 12 + [BLACK] * 6, np.uint8)
    assert m.shades(coat) == [120], "counted the black line as a shade of grey"
    assert m.same_area((60, 110, 200), (42, 77, 140)) and not m.same_area((60, 110, 200), (110, 65, 35))
    assert m.same_area((90, 90, 90), (200, 200, 200)) and not m.same_area((90, 90, 90), (60, 110, 200))

    square = np.full((4, 4, 4), 255, np.uint8)
    side, edge = m.edges(square)
    assert edge.sum() == 12 and side["left"][:, 0].all() and side["left"].sum() == 4 and side["bottom"][3].all()

    body = m.bodies({"a": person}, {"a": 13})
    assert body["mirrored shape"]["median"] == 1 and body["bottom row, foot widths"] == {"2 gap 2, 4 apart": 1}
    bag = np.pad(person, ((0, 0), (0, 3), (0, 0)))
    bag[17:21, 17:21] = HAIR
    assert m.bodies({"a": bag}, {"a": 13})["fully mirrored shape"] == 0

    skin = m.skin_tones({"a": person}, {"a": 13}, "overworld")
    ratios = [skin[f"{n} shade against the lightest"]["median"] for n in ("second", "third")]
    assert skin["shades"] == {3: 1} and ratios == [0.74, 0.38], skin
    forehead = person.copy()
    forehead[4:9, 5:13] = SKIN
    assert m.tones({"a": forehead}, {"a": 13})["hair or hat"]["shades"] == {1: 1}, "face skin counted as hair"
    lines = m.outline({"a": person}, {"a": 13})
    assert lines["edge pixels"]["black"] == share_black(person) and lines["black share by side"]["bottom"] == 1, lines
    assert lines["black share of the row under the chin, outline left out"]["median"] == 0.5, lines
    # One flat blue block with a darker blue line round it.
    coat = np.full((30, 10, 4), SHIRT, np.uint8)
    coat[[0, -1]] = coat[:, [0, -1]] = FOLD
    lines = m.outline({"a": coat}, {"a": 13})
    assert lines["edge pixels"]["darker shade of the fill"] == 1, lines
    assert lines["colored line against its fill"]["median"] == 0.7, lines
    seen = m.faces({"a": person, "b": closed}, {"a": 13, "b": 13})
    assert seen["eyes found"] == 1 and seen["no eyes found"] == ["b"] and seen["mouth width"] == {"2": 1}, seen
    for color, name in ((SHIRT, "blue"), (HAIR, "brown"), (BLACK, "black"), (WHITE, "white"), (SKIN, "beige"),
                        ((60, 150, 70, 255), "green"), ((200, 50, 50, 255), "red")):
        assert build.color_name(np.array([color] * 20, np.uint8)) == name, (name, build.color_name(np.array([color] * 20, np.uint8)))

    # The trainer finder learns from some figures and finds the chin on ones it never saw.
    rng = np.random.default_rng(1)
    lessons = [s.chin_lesson(trainer(rng, chin), chin) for chin in (16, 17, 18, 19, 20, 21) for _ in range(2)]
    weights = s.fit_trainer_chin(lessons)
    for chin in range(16, 22):
        found = s.trainer_chin(trainer(rng, chin, 72), weights)
        assert abs(found - chin) <= 1, (chin, found)

    # A wrong hand mark counts as a miss, and in the sample it belongs to.
    figures = {str(chin): trainer(rng, chin) for chin in range(16, 22)}
    right = {name: int(name) for name in figures}
    judged = m.check_chins(figures, [{k: v for k, v in right.items() if k != "18"}, {}, {"18": 14}], "trainer")
    assert judged == {"samples": [[5, 5], [0, 0], [0, 1]], "misses": {"18": [14, judged["misses"]["18"][1]]}}, judged
    assert m.check_chins({"a": person}, [{"a": 13}], "overworld")["samples"] == [[1, 1]]

    ruled = lambda *good: {kind: {"chin finder": {"samples": [[g, 20]]}} for kind, g in zip(s.CELL, good)}
    assert m.passes(ruled(18, 20)) and not m.passes(ruled(17, 20)) and not m.passes(ruled(20, 17))

    for kind, figure, chin in (("overworld", person, 13), ("trainer", trainer(rng, 18), 18)):
        figures = {str(i): figure for i in range(3)}
        solid, head_rows, hips = build.median_figure(kind, figures, dict.fromkeys(figures, chin))
        side, feet, _, rows = build.CANVAS[kind]
        done = build.paint(kind, solid, head_rows, hips)
        ys = np.where(done[..., 3] > 0)[0]
        assert done.shape == (side, side, 4) and ys.max() == feet and np.ptp(ys) + 1 <= rows, (kind, ys.min(), ys.max())
        assert set(np.unique(done[..., 3])) == {0, 255}
        assert len(np.unique(done[done[..., 3] > 0], axis=0)) <= 5
    print("ok")
