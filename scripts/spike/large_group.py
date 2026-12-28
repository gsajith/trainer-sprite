"""A photo of five or more people, for draw.py: what the provider is asked in place of group.py's two to four.

Nobody says how many there are. The model that lists their traits counts them, and that number goes back with the picture.
Its reply gives the count first and then the people, the nearest first, everybody in full. When it runs into the limit the
people it got to are used, and the image model takes the rest from the photo alone. So any reply gives a picture, unless
something else ended it, such as the provider's own filter.
"""
import base64, io, json, re, unicodedata
from typing import NamedTuple

from PIL import Image

import generate as g
from group import BACKGROUND, LONGEST_ARRANGEMENT, LONGEST_REPLY, NO_SHOES, SHOES, TRAITS, Canvas, filled, guide, line, text_of, true

MORE = "more"  # how many people the site asks for: five or more, as the photo's check says it
WIDE = Canvas(256, 128, 2304, 1152, 9)  # a photo wider than tall
SQUARE = Canvas(192, 192, 1536, 1536, 8)  # any other
EXACT = 40  # people. A larger crowd is "about" so many. Also the number handed on when the reply gives none
WHOLE = 0.8  # of the count. A list that ends by itself with fewer people than this stopped early, and the count holds
MOST_PER_PICTURE = 0.12  # dollars, where generate.py holds 0.10 for a picture. SQUARE takes nearly twice the output tokens of WIDE (OUTPUT_TOKENS in draw.py)
LONGEST_LIST = 3_450  # tokens the list may take in the picture's prompt, so that a picture stays under what is held for it
LABELS = 72  # tokens around one person's values in it
AS_WRITTEN = json.JSONDecoder(parse_int=str, parse_float=str)  # 1e15 stays that short


class Listed(NamedTuple):
    number: int  # of people
    counted: bool  # False when the reply gave no number that can be read
    people: list[dict]  # those described in full, the nearest first
    arrangement: str
    pink: bool


def ask_traits(photo):
    return g.chat(g.VISION_MODEL, (g.HERE / "prompts/traits-large-group.v1.txt").read_text(), photo, max_tokens=LONGEST_REPLY)


def value_of(name, text):
    """One value of the reply's object. None when it isn't there or was cut off."""
    if not (key := re.search(rf'"{name}"\s*:\s*', text)):
        return None
    try:
        return AS_WRITTEN.raw_decode(text, key.end())[0]
    except (ValueError, RecursionError):
        return None


def objects_in(text):
    """The objects at the start of a list's inside, up to the first that was cut off, and whether the list ends there."""
    found, at = [], 0
    while True:
        at += len(text[at:]) - len(text[at:].lstrip(", \t\r\n"))
        if at == len(text) or text[at] == "]":
            return found, at < len(text)
        try:
            one, at = AS_WRITTEN.raw_decode(text, at)
        except (ValueError, RecursionError):
            return found, False
        found += [one] if one and isinstance(one, dict) else []


def read_traits(data):
    """What a reply says, as far as it can be read: what is missing is left to the photo. An error only without a reply (text_of)."""
    text = text_of(data)
    start = re.search(r'"people"\s*:\s*\[', text)
    listed, ended = objects_in(text[start.end():] if start else "")

    count = str(value_of("count", text))
    count = int(count) if re.fullmatch(r"[0-9]{1,4}", count) and int(count) > 1 else None
    if len(listed) > 1 and ended and len(listed) >= WHOLE * (count or 0):
        number = len(listed)  # a whole list counts better than the number given before it
    else:
        number = count and max(count, len(listed))

    arrangement = value_of("arrangement", text)
    arrangement = arrangement if isinstance(arrangement, str) else ""
    people, left = [], LONGEST_LIST - tokens(arrangement, LONGEST_ARRANGEMENT)
    for one in listed:
        if not all(isinstance(one.get(name), str) for name in TRAITS):
            continue
        if NO_SHOES.fullmatch(plain(one["shoes"], g.LONGEST_TRAIT)):
            one["shoes"] = SHOES
        left -= LABELS + sum(tokens(one[name], g.LONGEST_TRAIT) for name in TRAITS)
        if left < 0:
            break
        people.append({name: plain(one[name], g.LONGEST_TRAIT) for name in TRAITS})

    try:
        pink = true(value_of("pink_or_purple_clothing", text))
    except KeyError:
        pink = True  # green suits more clothes than magenta when nobody can say
    return Listed(number or EXACT, number is not None, people, plain(arrangement, LONGEST_ARRANGEMENT) or "as in image 1.", pink)


def plain(value, longest):
    """One short line without accents or other scripts, whose characters can cost a token each."""
    return line(unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode(), longest)


def tokens(value, longest):
    """About the most tokens a value takes in the prompt (compared with OpenAI's o200k). The reply's own limit is in tokens too, so
    plain English can count as what it takes, five letters to a token. Fewer do where a word can take more than it did in the
    reply: two at the start of a value, and one all through a value with accents or odd spaces, which plain() changes."""
    odd = not value.isascii() or re.search(r"[^\S ]|  ", value)
    first, _, rest = plain(value, longest).partition("\n" if odd else " ")
    return sum(len(re.findall(rf"[A-Za-z][a-z]{{0,{more}}}|\s(?=[0-9])|[0-9]{{1,3}}|[^\sA-Za-z0-9]", f" {text}"))
               for text, more in ((first, 0 if odd else 1), (rest, 4)))


def described(n, one):
    return f"Person {n}:\n" + "\n".join(f"- {name.replace('_', ' ').capitalize()}: {one[name]}" for name in TRAITS)


def words(listed):
    """How the prompt names everybody, tells how many to draw, and opens the list of those described."""
    if not listed.counted:
        everybody, draw = "everybody in the photo that is image 1", "Draw everybody in the photo."
    elif listed.number > EXACT:
        everybody = f"the crowd of about {listed.number} people in image 1"
        draw = f"Draw a crowd of about {listed.number} people, as full as the one in image 1."
    else:
        everybody, draw = f"the {listed.number} people in image 1", f"Draw exactly {listed.number} people."
    looks = "their places, faces, hair, skin and clothes"
    if not listed.people:
        return everybody, draw, f"Nobody is described here. Take everybody from image 1 alone: {looks}."
    order = "The nearest and largest come first, so the order of this list is not their order in the picture: \"Who\" says where each one is. Do not mix up their traits"
    if listed.counted and len(listed.people) == listed.number:
        return everybody, draw, f"The {listed.number} people. {order}:"
    return everybody, draw, (f"Some of the people: {len(listed.people)} are described here, and there are more in image 1. Draw the others too, just as "
                             f"complete, and take them from image 1 alone: {looks}. {order}:")


def inputs(photo, listed, sheet, grey):
    """What image_call sends: the prompt, the three pictures and the size of the picture to return."""
    width, height = Image.open(io.BytesIO(base64.b64decode(photo.split(",")[1]))).size
    canvas, key = WIDE if width > height else SQUARE, g.key_for({"pink_or_purple_clothing": listed.pink})
    everybody, draw, opening = words(listed)
    prompt = filled("large-group.v1", canvas._asdict() | {
        "everybody": everybody, "draw": draw, "background": BACKGROUND[key], "arrangement": listed.arrangement,
        "traits": "\n".join([opening, *(described(n, one) for n, one in enumerate(listed.people, 1))])})
    return prompt, (photo, g.on_key(sheet, key), g.on_key(guide(grey, canvas), key)), f"{canvas.width}x{canvas.height}"


def webp_bytes(im):
    """The picture as it was drawn, in fewer bytes than a PNG. A crowd that fills it takes over 3.4 MB as a PNG, and a function on
    Vercel can answer with 4.5 MB, a third of which goes to base64."""
    file = io.BytesIO()
    im.save(file, "WEBP", lossless=True)
    return file.getvalue()
