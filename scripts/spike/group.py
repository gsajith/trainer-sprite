"""A photo of two to four people, for draw.py: what the provider is asked in place of generate.py's one person. large_group.py
does the same for five or more.

The people are drawn in one picture, arranged as in the photo. The model that lists their traits also says who is an adult,
who stands and who sits on shoulders. Those are fixed choices, because they pick the canvas and the size to draw at.
"""
import re
from typing import NamedTuple

from PIL import Image

import generate as g

MOST = 4  # people
LONGEST_REPLY = 2500  # tokens, which cost under generate.py's MOST_PER_TRAITS_CALL. Four people took up to 842
LONGEST_ARRANGEMENT = 400  # characters. Of 13 real ones the longest had 193
TRAITS = ("who", "held_by", "hair", "headwear", "glasses", "facial_hair", "skin_tone", "top", "bottoms", "shoes",
          "carried_or_worn_item", "arms", "legs", "size")
BLOCK = g.BLOCK["trainer"]
SHOES = "plain shoes that suit the outfit"  # when the list names none, or people stand on the ends of their trousers
# An answer that says only that no shoes can be seen. "Bare feet" and "partly hidden, dark sneakers" say more.
NO_SHOES = re.compile(r"((none|no|not|shoes|feet|visible|shown|seen|unseen|hidden|unknown|cut off|in|the|photo|picture)\b\W*)*", re.I)


class Canvas(NamedTuple):
    columns: int  # sprite pixels, as asked of the model
    rows: int
    width: int  # the picture around it
    height: int
    block: int = BLOCK  # picture pixels to one sprite pixel


SQUARE = Canvas(80, 80, 1024, 1024)  # one adult with children held or close
WIDE = Canvas(128, 80, 1536, 1024)
TALL = Canvas(80, 120, 1024, 1536)  # somebody on shoulders

# How large to draw them, by what the photo shows.
STANDING = ("- A standing adult is 76 blocks tall, from the top of the hair or hat to the soles of the shoes, and is 4 heads tall: the head to "
            "the chin is about 19 blocks. A shorter adult is a little shorter, never under 66 blocks. The feet of everybody who stands are on "
            "one line, 2 blocks above the bottom edge of the canvas.")
ON_SHOULDERS = STANDING + " The person on the shoulders is above that: the whole group is about 95 to 105 blocks tall."
LOW = ("- No adult stands up in full here, so the group is drawn larger: from the top of the highest head to the lowest foot it is 76 blocks "
       "tall. An adult's head to the chin is about 22 blocks. The lowest feet are 2 blocks above the bottom edge of the canvas.")
CHILDREN = ("\n- Children are clearly smaller than the adults, as in the photo, with rounder faces and shorter bodies. A child's head, from the "
            "top of the hair or hat to the chin, is at least 14 blocks high, so that both eyes and the mouth can be seen.")
BACKGROUND = {g.MAGENTA: "pure magenta #FF00FF. Use no magenta, pink or purple on the figures.",
              g.GREEN: "pure green #00FF00. Use no bright green on the figures."}


def filled(name, values):
    """A prompt with each {name} in it replaced, all in one go, so a value that holds one stays as it is."""
    text = (g.HERE / f"prompts/{name}.txt").read_text()
    return re.sub(r"\{(\w+)\}", lambda m: str(values[m[1]]), text)


def ask_traits(photo, people):
    # Not filled(): this prompt shows the model {colour} as a pattern.
    text = (g.HERE / "prompts/traits-group.v2.txt").read_text().replace("{people}", str(people))
    return g.chat(g.VISION_MODEL, text, photo, max_tokens=LONGEST_REPLY)


def true(value):
    """An error for any other answer than true or false, as a guess could pick the wrong canvas."""
    return {"true": True, "false": False}[str(value).lower()]


def person(one):
    """The traits of one person as they go into the prompt, and about how many tokens they take. An error when one is missing or is neither a string nor null."""
    values = {name: g.written(one[name], g.LONGEST_TRAIT) for name in TRAITS}
    if NO_SHOES.fullmatch(g.plain(one["shoes"] or "", g.LONGEST_TRAIT)):
        values["shoes"] = g.written(SHOES, g.LONGEST_TRAIT)
    return {name: text for name, (text, _) in values.items()}, sum(count for _, count in values.values())


def read_traits(data, people):
    """The trait list in a reply, each value as generate.py's written() has it. An error when it has another number of people, or lacks something."""
    said = g.object_in(g.text_of(data))
    if len(said["people"]) != people:
        raise ValueError("another number of people")
    if any(one["age"] not in ("adult", "child") for one in said["people"]):
        raise ValueError("neither adult nor child")
    people = [person(one)[0] |
              {"adult": one["age"] == "adult", "standing": true(one["standing"]), "on_shoulders": true(one["on_shoulders"])}
              for one in said["people"]]
    return {"arrangement": g.written(said["arrangement"], LONGEST_ARRANGEMENT)[0], "people": people,
            "pink_or_purple_clothing": true(said["pink_or_purple_clothing"])}


def adult(im):
    """The grey standing adult, without the empty rows and columns around it."""
    return im.crop(im.getbbox())


def guide(grey, canvas):
    """The grey adult in the picture we ask for, on clear, standing where the people stand."""
    page = Image.new("RGBA", (canvas.columns, canvas.rows))
    page.paste(grey, ((canvas.columns - grey.width) // 2, canvas.rows - 2 - grey.height))
    page = page.resize((canvas.columns * canvas.block, canvas.rows * canvas.block), Image.Resampling.NEAREST)
    picture = Image.new("RGBA", (canvas.width, canvas.height))
    picture.paste(page, ((canvas.width - page.width) // 2, (canvas.height - page.height) // 2))
    return picture


def inputs(photo, traits, sheet, grey):
    """What image_call sends: the prompt, the three pictures and the size of the picture to return."""
    people = traits["people"]
    adults = [one for one in people if one["adult"]]
    children = len(people) - len(adults)
    if any(one["on_shoulders"] for one in people):
        canvas, size = TALL, ON_SHOULDERS
    else:
        canvas = SQUARE if len(adults) == 1 else WIDE  # children alone stand side by side too
        size = STANDING if any(one["standing"] for one in adults) else LOW
    who = [f"{n} {one if n == 1 else many}" for n, one, many in ((len(adults), "adult", "adults"), (children, "child", "children")) if n]
    key = g.key_for(traits)
    listed = "\n".join(f"Person {n}:\n" + "\n".join(f"- {name.replace('_', ' ').capitalize()}: {one[name]}" for name in TRAITS)
                       for n, one in enumerate(people, 1))
    prompt = filled("group.v2", {
        "people": len(people), "who": " and ".join(who), "columns": canvas.columns, "rows": canvas.rows, "width": canvas.width,
        "height": canvas.height, "canvas_width": canvas.columns * BLOCK, "canvas_height": canvas.rows * BLOCK,
        "size": size + (CHILDREN if children else ""), "background": BACKGROUND[key], "arrangement": traits["arrangement"], "traits": listed})
    return prompt, (photo, g.on_key(sheet, key), g.on_key(guide(grey, canvas), key)), f"{canvas.width}x{canvas.height}"
