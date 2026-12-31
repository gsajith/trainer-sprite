"use client";

import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Creature, CreatureSource } from "@/lib/creatures";
import type { Box } from "@/lib/jev";
import { cutClose, feetOf, firstMeadow, firstPlace, keepFeet, least, leastUnit, meadowBox, type MeadowPlace, MOST_UNIT, MOST_ZOOM, nearest, onGround, photoBox, type PhotoPlace, pictureSize, type PictureShape, placeBeside, placeMeadow, placePhoto, placeSprite, sizeOnPhoto, spriteBox, type SpritePlace, WHOLE, TIMES } from "@/lib/scene";
import { type Size, spriteSize } from "@/lib/sprite-size";
import { edited, tellVisit } from "@/lib/visit";
import { mirror, pieces, type Pixels, SAVED, sticker } from "@/lib/sticker";
import { GoBack } from "../go-back";
import { useLook } from "../lineup/lineup";
import { COLORS, loadScenery, part, type Scenery } from "./backdrops";
import { type Added, Buddies, useCreatures } from "./buddy";
import { TRAVELS } from "./hand-over";
import { Icon } from "./icons";
import { useJiggle } from "./jiggle";
import { Cabinet, type Sign } from "./machine";
import machine from "./machine.module.css";
import { controlsIn, type Stage } from "./move";
import styles from "./output.module.css";
import { Pill } from "./pill";
import { type Behind, body, bounds, type Picture, type Placed, pngPicture, readPhoto, readPixels, vectorPicture } from "./picture";
import { Name } from "./name";
import { usePinch } from "./pinch";
import { controlsOf, pastEnd } from "./parts";
import { isStill } from "./reshape";
import { useChanges } from "./changes";
import { save } from "./saving";
import { Strip } from "./strip";

const WIDEST = 3; // the outline, in the sprite's own pixels

type Backdrop = "photo" | Scenery | "color" | "clear";
const ORDER: Backdrop[] = ["photo", "meadow", "night", "color", "clear"];
/** For a screen reader. The eye sees the picture. */
const NAMES: Record<Backdrop, string> = { photo: "Your photo", meadow: "Meadow", night: "Meadow at night", color: "Plain color", clear: "Transparent" };

/** The keys' icons have the same names. */
const SHAPES: Record<PictureShape, string> = { tall: "Tall picture", square: "Square picture", wide: "Wide picture", photo: "Picture in the photo's shape" };

type Point = { x: number; y: number };
/** Where somebody was moved to and, once the picture got another shape, how far down it their feet were before. */
type Moved = SpritePlace & { feet?: number };
/** Where a buddy stood as it came. Without a place it is about to get one, in this size. */
type Began = { times: number; place?: SpritePlace };
/** What stands on the picture and can be moved: the sprite, or the key of a buddy. */
type Figure = number;
const SPRITE: Figure = 0;
/** What can be moved behind them. By day and at night it is the same meadow. */
type Back = "photo" | "meadow";
/** For /screens: buddies that are there from the start, with the keys 1, 2 and so on, and where they and the sprite stand. The last buddy is in front, or with `leads` the sprite. They are placed in the tall picture, which then gets the shape `to`, as after a press. */
export type Arranged = { buddies: Creature[]; moved?: Partial<Record<Figure, SpritePlace>>; leads?: boolean; to?: PictureShape };
type Props = {
  sign?: Sign;
  stage?: Stage;
  /** Gone after a reload, because the site never stores it. */
  photo?: string;
  /** Where in the photo the person is, so that they show and the sprite stands beside them. */
  person?: Box;
  sprite: string;
  /** It was drawn before, so this press made nothing new. */
  saved?: boolean;
  mainKey?: RefObject<HTMLAnchorElement | null>;
  /** Without it the machine has no "New photo" key. */
  onNew?: () => void;
  /** It was opened from the box under the last page's machine, and the sprite comes from there (hand-over.ts). Its pill leads back there. */
  opened?: boolean;
  /** Where buddies come from. Without it there are none. */
  creatures?: CreatureSource;
  arranged?: Arranged;
  /** For /screens: the sprite, the photo and the scenery never arrive. */
  held?: boolean;
  /** For the video on /screens: whether the selected one has its corner marks. Without it, it does. */
  marks?: boolean;
  /** For the video on /screens: a line among the controls that changes the scene, in place of the arrows on the picture. */
  sceneRow?: (scenes: { count: number; at: number; step: (by: number) => void }) => ReactNode;
  /** Gets what the picture shows, for the sprite's way onto it (entrance.tsx). */
  drawnRef?: RefObject<Picture | undefined>;
  /** What stands below the machine. */
  children?: ReactNode;
};

/** The machine with a finished sprite: a picture of it on a scene, everything that changes the picture, and the files. All of it happens in the browser, and no photo is sent anywhere. */
export function Output({ sign, stage, photo, person, sprite, saved, mainKey, onNew, opened = false, creatures, arranged, held: holdsBack, marks, sceneRow, drawnRef, children }: Props) {
  const { look } = useLook();
  const [shape, setShape] = useState<PictureShape>("tall");
  const [renews] = useState(!!onNew); // the key shrinks away from who signs out
  const [next, setNext] = useState(arranged?.to); // a shape that /screens asks for, until everything is loaded
  const [stroke, setStroke] = useState(1);
  const [shadow, setShadow] = useState(true);
  const [turned, setTurned] = useState<Partial<Record<Figure | Back, boolean>>>({});
  const [chosen, setBackdrop] = useState<Backdrop>();
  const [color, setColor] = useState(COLORS[0]);
  const [side, setSide] = useState(1); // where the scene came from last: 1 is the right
  const [missing, setMissing] = useState<(Backdrop | "sprite")[]>([]); // what didn't load
  const [taken, setTaken] = useState<HTMLCanvasElement>(); // the photo, once it is read
  const [photoMoved, setPhotoMoved] = useState<PhotoPlace>();
  const [meadowMoved, setMeadowMoved] = useState<MeadowPlace>();
  const [moved, setMoved] = useState<Partial<Record<Figure, Moved>>>(arranged?.moved ?? {});
  const [began, setBegan] = useState<Partial<Record<Figure, Began>>>({});
  const [marked, setMarked] = useState<"front" | Back | undefined>("front"); // what a press has selected, until one beside everything or a second one on what is behind
  const [aimed, setAimed] = useState<Figure>(); // the one the Tab key went to, which stays where it is among the others. Else the one in front is selected
  const [added, setAdded] = useState<Added[]>(arranged?.buddies.map((one, i) => ({ ...one, key: i + 1 })) ?? []);
  const [order, setOrder] = useState<Figure[]>(() => {
    const buddies = added.map(({ key }) => key);
    return arranged?.leads ? [...buddies, SPRITE] : [SPRITE, ...buddies];
  }); // from the back to the front: the last one touched is in front, and is the one that the keys change
  const [pixels, setPixels] = useState<Pixels>();
  const [scenery, setScenery] = useState<Awaited<ReturnType<typeof loadScenery>>>();
  const [shown, setShown] = useState<Size>(); // how many of the window's pixels the picture takes
  const [files, setFiles] = useState<{ png: File; pngUrl: string; svgUrl?: string }>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const held = useRef<Figure | Back>(undefined); // what the fingers or a pinch have hold of
  const again = useRef<Point>(undefined); // where a finger came down on the photo or the meadow that was selected already, until it moves
  const quiet = arranged?.buddies.length ?? 0;
  const [grabbed, setGrabbed] = useState(false);
  const busy = useRef(stage === "arrive" ? (isStill() ? look.swap / 2 : controlsIn(look)) : opened ? TRAVELS : 0); // making the files would make the way onto the screen stutter

  const hasPhoto = !!photo && !missing.includes("photo");
  const stops = ORDER.filter((one) => (one === "photo" ? hasPhoto : !missing.includes(one)));
  const backdrop = chosen && stops.includes(chosen) ? chosen : stops[0];
  const [onPhoto, alone] = [backdrop === "photo", backdrop === "clear"];
  const behindPhoto = onPhoto ? taken : undefined;
  const drawing = backdrop === "meadow" || backdrop === "night" ? scenery?.[backdrop] : undefined;
  const back: Back | undefined = behindPhoto ? "photo" : drawing && "meadow";
  const reads = useCreatures(creatures, added);
  const read = (key: Figure) => {
    if (key === SPRITE) return pixels;
    const found = reads.of(added.find((one) => one.key === key)!);
    return found === "failed" ? undefined : found;
  };
  const made: Partial<Record<Figure, Made>> = !pixels ? {} : Object.fromEntries(order.flatMap((key) => (read(key) ? [[key, makeSticker(read(key)!, !!turned[key], stroke, shadow)]] : [])));
  const there = order.filter((one) => made[one]); // what is loaded, from the back to the front
  const several = there.length > 1;
  const picked = there.find((one) => one === aimed) ?? there.at(-1) ?? SPRITE;
  const backPicked = !!back && marked === back; // the keys are the photo's or the meadow's
  const figureOf = (one: Figure): Size => (made[one] ? body(made[one]) : spriteSize(sprite));
  // Everything is placed as on a picture of this size, so that nothing moves from one scene to the next.
  const whole = pictureSize(shape, taken);
  const middle = person && { x: (person.left + person.right) / 2, y: (person.top + person.bottom) / 2 };
  const firstPhoto = middle ? { ...middle, zoom: 1 } : WHOLE;
  const photoPlace = photoMoved ?? firstPhoto;

  const placed = taken && photoBox(firstPhoto, taken, whole);
  const across = placed && middle ? (placed.x + middle.x * placed.width) / whole.width : 0.5;
  const low = Math.min(TIMES.least, ...[SPRITE, ...there].map((one) => least(figureOf(one), whole))); // the same for all, so that they can be made equal
  const below = TIMES.least - TIMES.step; // where the slider has the size of a group that is too large at the first step
  const beside = hasPhoto ? across : undefined;
  const firstSprite = firstPlace(figureOf(SPRITE), whole, beside);
  /** A buddy stands on the ground until it is moved, in a picture of any shape. */
  const first = (one: Figure): SpritePlace => {
    const at = one === SPRITE ? firstSprite : began[one]?.place;
    return !at ? firstSprite : one === SPRITE ? at : onGround(at, figureOf(one), whole);
  };
  /** Where it is, within what this shape allows. */
  const own = (one: Figure, all = moved): SpritePlace => {
    const at = all[one];
    const place = placeSprite(at ?? first(one), whole, {}, low);
    if (at?.feet === undefined) return place;
    return { ...keepFeet({ ...place, times: nearest(place.times, low) }, at.feet, figureOf(one), whole), times: place.times };
  };
  /** Sizes go in steps, so that two are easy to make equal. What is kept is the size in between, or a slow pinch would never reach the next step. */
  const stand = (one: Figure) => {
    if (!moved[one]) return first(one);
    const at = own(one);
    return { ...at, times: nearest(at.times, low) };
  };
  // A buddy gets its first place once it is loaded, because the place depends on how wide it is.
  const comes = there.filter((one) => one !== SPRITE && !began[one]?.place && !moved[one]);
  if (comes.length) setBegan({ ...began, ...arrive([SPRITE, ...there.filter((one) => one !== SPRITE && !comes.includes(one))].map((one) => ({ place: stand(one), figure: figureOf(one) })), comes.map((one) => ({ one, figure: figureOf(one), times: began[one]?.times })), whole) });
  const { width, height } = whole;
  const size = useMemo(() => ({ width, height }), [width, height]);
  // With nothing behind them, the file is the stickers alone, cut close. Its size follows the sprite's, wherever that is in the order.
  const cast = [SPRITE, ...there.filter((one) => one !== SPRITE)];
  const cut = !alone || !made[SPRITE] ? undefined : several ? cutClose(cast.map((one) => ({ place: stand(one), figure: body(made[one]!), whole: bounds(made[one]!.whole) })), whole, SAVED) : onlySticker(made[SPRITE]);
  const meadow = useMemo(() => drawing?.(size), [drawing, size]);
  const meadowPlace = meadowMoved ?? firstMeadow(whole);
  const seen = meadowBox(meadowPlace, whole);
  const saves = cut?.size ?? (behindPhoto ? sizeOnPhoto(shape, behindPhoto) : size); // what the file has, which a small photo keeps smaller
  const [fileWidth, fileHeight] = [saves.width, saves.height].map(Math.round);

  /** What is chosen but not loaded yet is "waiting". Nothing at all is the transparent scene alone, or a file made too early would be clear. */
  const behind = useMemo<Behind | "waiting">(() => {
    if (backdrop === "clear") return;
    if (backdrop === "color") return { color };
    if (backdrop === "photo") return behindPhoto ? { photo: behindPhoto, place: photoPlace, turned: turned.photo } : "waiting";
    if (!meadow) return "waiting";
    const pixels = part(meadow, seen);
    return { pixels: turned.meadow ? mirror(pixels) : pixels, unit: seen.unit, view: { name: backdrop, whole: meadow, x: seen.x, y: seen.y, turned: turned.meadow } };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place by its values, because it can be a new one each time
  }, [backdrop, color, behindPhoto, photoPlace.x, photoPlace.y, photoPlace.zoom, turned.photo, meadow, seen.x, seen.y, seen.width, seen.height, seen.unit, turned.meadow]);

  useEffect(() => {
    if (holdsBack) return;
    let gone = false;
    loadScenery().then((all) => {
      if (gone) return;
      setScenery(all);
      setMissing((old) => [...old, ...(["meadow", "night"] as const).filter((one) => !all[one])]);
    });
    return () => {
      gone = true;
    };
  }, [holdsBack]);

  useEffect(() => {
    if (holdsBack) return;
    let gone = false;
    readPixels(sprite).then((read) => gone || (read ? setPixels(read) : setMissing((old) => [...old, "sprite"])));
    return () => {
      gone = true;
    };
  }, [sprite, holdsBack]);

  useEffect(() => {
    if (!photo || holdsBack) return;
    let gone = false;
    readPhoto(photo).then((read) => gone || (read ? setTaken(read) : setMissing((old) => [...old, "photo"])));
    return () => {
      gone = true;
    };
  }, [photo, holdsBack]);

  useEffect(() => {
    const frame = canvas.current!;
    const watch = new ResizeObserver(([{ contentRect }]) => {
      if (frame.style.width) return; // on its way to another shape, which draws it itself (changes.ts)
      const times = devicePixelRatio * (frame.getBoundingClientRect().width / contentRect.width || 1); // the video on /screens draws the page larger
      setShown({ width: Math.round(contentRect.width * times), height: Math.round(contentRect.height * times) });
    });
    watch.observe(frame);
    return () => watch.disconnect();
  }, []);

  // A press beside everything ends the selection, wherever on the page it is. A finger that scrolls the page sends no "pointerup".
  useEffect(() => {
    let beside = false;
    const down = ({ target }: Event) => {
      beside = !(target as Element).closest("canvas[role=img], a, button, input, dialog, [data-controls]");
    };
    const up = () => beside && setMarked(undefined);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
    };
  }, []);

  // The files are ready before a press, because a browser only opens its share sheet right after one. They wait until the hand rests.
  const stickers = useSame(there.map((one) => ({ key: one, ...made[one]!, place: stand(one) })));
  const picture = useMemo<Picture | undefined>(() => (stickers.length ? { size, behind: behind === "waiting" ? undefined : behind, stickers } : undefined), [stickers, size, behind]);
  // Where the photo lies on the picture, in parts of it, for the way back to the home screen (back.ts).
  const laid = picture?.behind && "photo" in picture.behind && !picture.behind.turned ? photoBox(picture.behind.place, picture.behind.photo, picture.size) : undefined;
  const photoAt = laid && [laid.x / size.width, laid.y / size.height, laid.width / size.width, laid.height / size.height].join(" ");
  const selected = backPicked ? "behind" : marks !== false && marked === "front" ? picture?.stickers.find(({ key }) => key === picked) : undefined;
  const cutStickers = useSame(cut ? there.map((one) => ({ ...made[one]!, place: cut.places[cast.indexOf(one)] })) : []);
  const filed = useMemo<Picture | undefined>(
    () => (!alone ? picture : cutStickers.length ? { size: { width: fileWidth, height: fileHeight }, behind: undefined, stickers: cutStickers } : undefined),
    [alone, picture, cutStickers, fileWidth, fileHeight],
  );
  const { changes, begin } = useChanges({ canvas, picture, selected, shown, onShown: setShown, quiet, arrives: opened || stage === "arrive" });
  useEffect(() => {
    if (drawnRef && behind !== "waiting") drawnRef.current = picture;
  }, [drawnRef, picture, behind]);
  useJiggle({
    canvas,
    picture,
    selected,
    shown,
    stage,
    ready: !alone && !!picture && behind !== "waiting" && !changes,
    touched: grabbed || !!moved[SPRITE] || !!turned[SPRITE] || stroke !== 1 || !shadow || added.length > 0,
  });
  const buddyComes = added.some((one) => !reads.of(one));
  useEffect(() => {
    if (!filed || behind === "waiting" || buddyComes) return;
    let gone = false;
    const urls: string[] = [];
    const address = (blob: Blob) => (urls.push(URL.createObjectURL(blob)), urls.at(-1)!);
    const timer = setTimeout(async () => {
      const file = await pngPicture(filed, { width: fileWidth, height: fileHeight });
      if (gone) return;
      const png = new File([file], "spritebooth.png", { type: "image/png" });
      const drawing = vectorPicture(filed);
      setFiles({ png, pngUrl: address(png), svgUrl: drawing && address(new Blob([drawing], { type: "image/svg+xml" })) });
    }, busy.current + 200);
    busy.current = 0;
    return () => {
      gone = true;
      clearTimeout(timer);
      setFiles(undefined);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [filed, behind, buddyComes, fileWidth, fileHeight]);

  function step(by: number) {
    edited("scene");
    begin("scene", by);
    setSide(by);
    setBackdrop(stops[(stops.indexOf(backdrop) + by + stops.length) % stops.length]);
  }
  function change(what: Figure | Back, by: { x?: number; y?: number; times?: number; around?: Point }) {
    if (by.x || by.y) edited("move");
    if (by.times && by.times !== 1) edited("size");
    if (typeof what === "number") return setMoved((old) => ({ ...old, [what]: placeSprite(own(what, old), whole, by, low) }));
    const way = turned[what] ? -1 : 1; // the place is that of the photo or the meadow before the flip
    const { x = 0, times, around } = by;
    const moving = { x: x * way, y: by.y, times, around: around && { x: around.x * way, y: around.y } };
    if (what === "meadow") setMeadowMoved((old = firstMeadow(whole)) => placeMeadow(old, whole, moving));
    else if (behindPhoto) setPhotoMoved((old = firstPhoto) => placePhoto(old, behindPhoto, whole, moving));
  }

  /** Until the sprite is moved it starts anew in each shape, with another size, and buddies that were moved stay as large beside it. The other buddies always come anew, because another shape has other free places. Beside a sprite that was moved they keep their size when it isn't the sprite's. */
  function reshape(to: PictureShape) {
    if (to === shape) return;
    setShape(to);
    const larger = moved[SPRITE] ? 1 : firstPlace(figureOf(SPRITE), pictureSize(to, taken), beside).times / firstSprite.times;
    setMoved((old) => Object.fromEntries(order.flatMap((one) => (old[one] ? [[one, { ...old[one], times: old[one].times * larger, feet: old[one].feet ?? feetOf(stand(one), figureOf(one), whole) }]] : []))));
    const sprite = stand(SPRITE).times;
    setBegan((old) => (moved[SPRITE] ? Object.fromEntries(order.flatMap((one) => (old[one] && old[one].times !== sprite ? [[one, { times: old[one].times }]] : []))) : {}));
  }

  if (next && pixels && (taken || !hasPhoto) && !buddyComes) {
    setNext(undefined);
    reshape(next);
  }

  const changed = Object.keys(moved).length > 0 || !!photoMoved || !!meadowMoved || Object.values(turned).some(Boolean); // another scene alone is one press of an arrow away
  function reset() {
    edited("reset");
    begin("reset", backdrop !== stops[0] ? -1 : undefined); // the first scene pushes this one out
    setMoved({});
    setBegan({});
    setPhotoMoved(undefined);
    setMeadowMoved(undefined);
    setTurned({});
    setBackdrop(stops[0]);
    setSide(-1);
    canvas.current!.focus({ preventScroll: true }); // the key goes away
  }

  function flip() {
    edited("flip");
    begin("flip");
    setTurned((old) => ({ ...old, [chosenOne]: !old[chosenOne] }));
  }

  function toFront(one: Figure) {
    setOrder((old) => [...old.filter((other) => other !== one), one]);
    setAimed(undefined);
    setMarked("front");
  }

  function add(creature: Creature) {
    edited("buddy");
    const key = Math.max(SPRITE, ...order) + 1;
    setAdded((old) => [...old, { ...creature, key }]);
    toFront(key);
  }

  function remove({ key }: Added) {
    const without = <T,>(all: Partial<Record<Figure, T>>) => Object.fromEntries(Object.entries(all).filter(([one]) => +one !== key));
    setAdded((old) => old.filter((one) => one.key !== key));
    setOrder((old) => old.filter((one) => one !== key));
    setMoved(without);
    setBegan(without);
    setTurned(without);
  }

  /** From the window's pixels to the picture's, measured from the picture's middle. */
  function inPicture(at: Point) {
    const frame = canvas.current!.getBoundingClientRect();
    const scale = width / frame.width;
    return { x: (at.x - frame.left - frame.width / 2) * scale, y: (at.y - frame.top - frame.height / 2) * scale, scale };
  }

  /** The sprite or a buddy if one is there, the one in front first. */
  function under(point: Point) {
    const at = inPicture(point);
    const room = 12 * at.scale; // for a finger, beside a small sprite
    const [px, py] = [at.x + width / 2, at.y + height / 2];
    const touches = (one: Figure, room: number) => {
      const box = spriteBox(stand(one), figureOf(one), size);
      return px > box.x - room && px < box.x + box.width + room && py > box.y - room && py < box.y + box.height + room;
    };
    const all = [...there].reverse();
    return all.find((one) => touches(one, 0)) ?? all.find((one) => touches(one, room)); // the room around one doesn't cover the other
  }

  /** Takes hold of what is there, and else of the photo or the meadow. */
  function hold(point: Point) {
    const found = under(point) ?? (back || several ? undefined : SPRITE); // alone with nothing behind it, it moves from anywhere
    if (found === undefined) setMarked(back);
    else {
      toFront(found);
      setGrabbed(true);
    }
    held.current = found ?? back;
  }

  function press(event: PointerEvent) {
    canvas.current!.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    again.current = undefined;
    if (fingers.current.size > 1) return;
    hold({ x: event.clientX, y: event.clientY });
    if (backPicked && held.current === back) again.current = { x: event.clientX, y: event.clientY };
  }

  /** Their sizes, for the slider and for how far a scroll goes. */
  const slide = {
    photo: { min: 1, max: MOST_ZOOM, step: 0.1, value: photoPlace.zoom, now: photoPlace.zoom },
    meadow: { min: leastUnit(whole), max: MOST_UNIT, step: 1, value: seen.unit, now: meadowPlace.unit },
  };

  usePinch(canvas, {
    begin: (at) => fingers.current.size || hold(at),
    pinch: (times, at) => fingers.current.size || (held.current !== undefined && change(held.current, { times, around: inPicture(at) })), // fingers on the screen do it themselves
    scrolls: (at, larger) => !!back && under(at) === undefined && (larger ? slide[back].value < slide[back].max : slide[back].value > slide[back].min), // else the page scrolls
  });

  function move(event: PointerEvent) {
    if (!fingers.current.has(event.pointerId)) return; // a mouse that only passes by, maybe during a scroll that has hold of something
    if (event.buttons === 0) return lift(event); // released where the browser didn't say so, such as outside its window
    if (held.current === undefined) return;
    if (again.current && Math.hypot(event.clientX - again.current.x, event.clientY - again.current.y) > 6) again.current = undefined;
    const before = grip([...fingers.current.values()]);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = grip([...fingers.current.values()]);
    const spread = before.apart && now.apart ? now.apart / before.apart : 1;
    const around = inPicture(now);
    change(held.current, { x: (now.x - before.x) * around.scale, y: (now.y - before.y) * around.scale, times: spread, around });
  }

  function lift(event: PointerEvent) {
    fingers.current.delete(event.pointerId);
    if (again.current && event.type === "pointerup") setMarked(undefined); // the size keys are the last sprite's again
    again.current = undefined;
    if (!fingers.current.size) held.current = undefined;
  }

  /** The arrow keys move what is selected, and with Shift the photo or the meadow, which plus and minus resize and Shift and Enter selects. Enter brings the one at the back to the front, so that it goes through all of them. */
  function type(event: KeyboardEvent) {
    if (event.key === "Enter" && event.shiftKey) return setMarked(backPicked ? undefined : back);
    if (event.key === "Enter" && several) return toFront(there[0]);
    if ("+=-_".includes(event.key) && !event.ctrlKey && !event.metaKey) return back && change(back, { times: "+=".includes(event.key) ? 1.1 : 1 / 1.1 });
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    const what = event.shiftKey || backPicked ? back : picked;
    if (what !== undefined) change(what, { x: way[0] * (width / 50), y: way[1] * (width / 50) });
  }

  const chosenOne = backPicked ? back : picked;
  /** What the Tab key goes through: what is behind, the sprite, and the buddies as they were added. The canvas can't have a focus for each, so each has a key that nobody sees, and the yellow corners show where the focus is. */
  const stopsAt = [...(back ? [back] : []), ...[...there].sort((a, b) => a - b)];
  const nameOf = (one: Figure | Back) => (typeof one === "string" ? one : (added.find(({ key }) => key === one)?.name ?? "sprite"));
  function aim(one: Figure | Back) {
    if (typeof one === "number") setAimed(one);
    setMarked(typeof one === "number" ? "front" : one);
  }
  /** The same keys as on the canvas, but plus and minus resize what has the focus, and Enter is the key's own press. */
  function typeOn(one: Figure | Back, event: KeyboardEvent) {
    if (event.key === "Enter") return;
    if (typeof one === "number" && "+=-_".includes(event.key) && !event.ctrlKey && !event.metaKey) return change(one, { times: "+=".includes(event.key) ? 1.1 : 1 / 1.1 });
    type(event);
  }
  const name = nameOf(chosenOne);
  const { times } = stand(picked);
  const slider = backPicked
    ? slide[back]
    : { min: low < TIMES.least ? below : TIMES.least, max: TIMES.most, step: TIMES.step, value: times < TIMES.least ? below : times, now: own(picked).times };

  // After "New photo" the lines of controls go out to the sides that they came from. Those that are still on their way in turn round (entrance.tsx).
  const place = useRef<HTMLDivElement>(null);
  const { swap } = look;
  useLayoutEffect(() => {
    if (stage !== "unturn" || isStill()) return;
    const screen = place.current!;
    controlsOf(screen).forEach(({ part, side }) => {
      part.animate({ position: ["relative", "relative"], left: ["0px", `${pastEnd(part, screen, side)}px`] }, { duration: swap / 2, easing: "cubic-bezier(0.4, 0, 0.7, 0.7)", fill: "forwards" }); // they stay there until this screen goes
    });
  }, [stage, swap]);

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      head={
        <>
          {opened ? (
            <GoBack />
          ) : renews ? (
            <Pill back gone={!onNew} onClick={onNew && (() => (tellVisit("make another pressed"), onNew()))}>
              New photo
            </Pill>
          ) : null}
          <div className={`${machine.options} ${styles.shapes}`} data-hangs role="group" aria-label="Shape of the picture">
            {(Object.keys(SHAPES) as PictureShape[]).map((one) =>
              one === "photo" && !hasPhoto ? null : (
                <button key={one} type="button" aria-label={SHAPES[one]} title={SHAPES[one]} aria-pressed={one === shape} disabled={alone} onClick={() => {
                  if (one !== shape) {
                    begin("shape");
                    edited("shape");
                  }
                  reshape(one);
                }}>
                  <Icon name={one} className={styles.outline} />
                </button>
              ),
            )}
          </div>
        </>
      }
      screen={
        <div ref={place} data-screen data-finished data-buddies={!!creatures} className={`${machine.screen} ${styles.screen}`} style={{ "--shape": width / height } as CSSProperties}>
          <div className={`${machine.well} ${styles.view}`}>
            <canvas
              ref={canvas}
              tabIndex={-1}
              role="img"
              aria-label={several ? `Trainer sprite and ${there.length - 1} Pokémon` : "Trainer sprite"}
              className={styles.picture}
              data-clear={alone}
              data-photo-at={photoAt}
              onPointerDown={press}
              onPointerMove={move}
              onPointerUp={lift}
              onPointerCancel={lift}
              onKeyDown={type}
            />
            {stopsAt.map((one) => (
              <button key={one} type="button" className={styles.stop} aria-label={`Select ${nameOf(one)}. Arrow keys move it, plus and minus resize it.${several && one !== back ? " Enter brings it to the front." : ""}`} onFocus={() => aim(one)} onClick={() => typeof one === "number" && toFront(one)} onKeyDown={(event) => typeOn(one, event)} />
            ))}
            <button type="button" className={styles.reset} aria-label="Reset the picture" data-gone={!changed || undefined} inert={!changed} onClick={reset}>
              Reset
            </button>
            {sceneRow ? null : (
              <>
                <button type="button" className={styles.arrow} aria-label="Scene before" onClick={() => step(-1)}>
                  <Icon name="left" className={styles.icon} />
                </button>
                <button type="button" className={styles.arrow} aria-label="Next scene" onClick={() => step(1)}>
                  <Icon name="right" className={styles.icon} />
                </button>
              </>
            )}
            <div className={styles.colors} role="group" aria-label="Color" data-gone={backdrop !== "color" || undefined} inert={backdrop !== "color"}>
              {COLORS.map((one, i) => (
                <button key={one} type="button" aria-label={`Color ${i + 1}`} aria-pressed={one === color} style={{ background: one, "--nth": side > 0 ? COLORS.length - i : i } as CSSProperties} onClick={() => (edited("color"), setColor(one))} />
              ))}
              <input type="color" aria-label="Any color" value={color} style={{ "--nth": side > 0 ? 0 : COLORS.length } as CSSProperties} onChange={(event) => (edited("color"), setColor(event.target.value))} />
            </div>
          </div>
          <div data-controls className={`${machine.options} ${styles.controls}`}>
            {sceneRow?.({ count: stops.length, at: stops.indexOf(backdrop), step })}
            {creatures ? <Buddies source={creatures} buddies={added} reads={reads} front={order.findLast((one) => one !== SPRITE)} onChoose={({ key }) => toFront(key)} onAdd={add} onRemove={remove} /> : null}
            <div className={styles.line}>
              <Name key={name}>{name}</Name>
              <input type="range" aria-label={`Scale ${name}`} min={slider.min} max={slider.max} step={slider.step} value={slider.value} onChange={(event) => change(chosenOne, { times: event.target.valueAsNumber / slider.now })} />
              <button type="button" className={styles.flip} aria-label={`Flip ${name}`} title={`Flip ${name}`} aria-pressed={!!turned[chosenOne]} onClick={flip}>
                <Icon name="flip" className={styles.icon} />
              </button>
            </div>
            <div className={styles.line} role="group" aria-label="Outline and shadow">
              <span aria-hidden="true">Outline</span>
              <input type="range" aria-label="Outline" min={0} max={WIDEST} step={1} value={stroke} onChange={(event) => (edited("outline"), setStroke(event.target.valueAsNumber))} />
              <button type="button" className={styles.shadow} aria-label="Shadow" title="Shadow" aria-pressed={shadow} onClick={() => (edited("shadow"), setShadow(!shadow))}>
                <Icon name="shadow" className={styles.icon} />
              </button>
            </div>
          </div>
        </div>
      }
      keys={
        <div className={`${machine.keys} ${machine.saves} ${styles.keys}`}>
          <a ref={mainKey} href={files?.pngUrl ?? "#"} download="spritebooth.png" className={machine.key} aria-disabled={!files} onClick={(event) => (files ? save(event, files) : event.preventDefault())}>
            Save as image
          </a>
          <a href={files?.svgUrl ?? "#"} download="spritebooth.svg" className={`${machine.key} ${machine.light}`} data-blocked={onPhoto} aria-disabled={!files?.svgUrl} onClick={(event) => (files?.svgUrl ? tellVisit("sprite saved", { file: "vector" }) : event.preventDefault())}>
            <span>
              Save as vector
              {onPhoto ? (
                <small>
                  <Icon name="none" className={styles.none} /> Photo bg
                </small>
              ) : null}
            </span>
          </a>
        </div>
      }
    >
      <div className={machine.unseen} aria-live="polite">
        {chosen ? NAMES[backdrop] : null}
      </div>
      <Strip said={missing.includes("sprite") ? "Your sprite didn't load. Reload the page." : null} />
      {saved ? <div>You made this one already.</div> : null}
      {children}
    </Cabinet>
  );
}

type Made = Omit<Placed, "place">;

const stickers = new WeakMap<Pixels, Map<string, Made>>();
/** Made once for each way the editor can show it, so that a drag, which draws the picture again and again, makes none. */
function makeSticker(pixels: Pixels, turned: boolean, stroke: number, shadow: boolean): Made {
  const known = stickers.get(pixels) ?? new Map<string, Made>();
  stickers.set(pixels, known);
  const way = [turned, stroke, shadow].join();
  const own = turned ? mirror(pixels) : pixels;
  const made = known.get(way) ?? { whole: sticker(own, stroke, shadow), pieces: pieces(own, stroke, shadow) };
  known.set(way, made);
  return made;
}

/** The same list as before while the stickers and their places are, because both can be new objects each time. */
function useSame(all: Placed[]): Placed[] {
  const [kept, keep] = useState(all);
  const same = kept.length === all.length && all.every(({ whole, place: { x, y, times } }, i) => whole === kept[i].whole && all[i].key === kept[i].key && x === kept[i].place.x && y === kept[i].place.y && times === kept[i].place.times);
  if (!same) keep(all);
  return same ? kept : all;
}

/** Where those that come stand, one after the other in the order they were added. The first of the others is the sprite, whose pixels theirs are as large as, unless they have a size already. */
function arrive(others: { place: SpritePlace; figure: Size }[], comes: { one: Figure; figure: Size; times?: number }[], picture: Size): Record<Figure, Began> {
  const all = [...others];
  return Object.fromEntries(
    [...comes].sort((a, b) => a.one - b.one).map(({ one, figure, times = others[0].place.times }) => {
      const place = placeBeside(all, figure, picture, times);
      all.push({ place, figure });
      return [one, { times, place }];
    }),
  );
}

/** The whole sticker fills the picture. */
function onlySticker(sticker: Made): ReturnType<typeof cutClose> {
  const [made, figure] = [sticker.whole, body(sticker)];
  const place = { x: (figure.x + figure.width / 2) / made.width, y: (figure.y + figure.height / 2) / made.height, times: SAVED };
  return { size: { width: made.width * SAVED, height: made.height * SAVED }, places: [place] };
}

/** Between the fingers, and how far apart they are. 0 for a single one. */
function grip(all: Point[]) {
  const [one, two = one] = all;
  return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
}
