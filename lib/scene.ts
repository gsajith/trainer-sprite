// Where things lie on the picture that the editor makes. In its own pixels, without a canvas.
import type { Size } from "./sprite-size";

/** The shapes a picture can have. "photo" is the shape of the photo behind the sprite. */
export type PictureShape = "wide" | "tall" | "square" | "photo";

const SIZES = { wide: { width: 1600, height: 900 }, tall: { width: 1080, height: 1350 }, square: { width: 1080, height: 1080 } };
const LONGEST = 1600;

/** The picture's size. Without a photo, "photo" is the tall one. */
export function pictureSize(shape: PictureShape, photo?: Size): Size {
  if (shape !== "photo") return SIZES[shape];
  if (!photo) return SIZES.tall;
  const times = LONGEST / Math.max(photo.width, photo.height);
  return { width: Math.round(photo.width * times), height: Math.round(photo.height * times) };
}

/** The same shape, but no larger than the photo behind it has pixels for, so that a small photo isn't stretched. Zooming in on it doesn't count. */
export function sizeOnPhoto(shape: PictureShape, photo: Size): Size {
  const { width, height } = pictureSize(shape, photo);
  const times = Math.min(1, photo.width / width, photo.height / height);
  return { width: Math.round(width * times), height: Math.round(height * times) };
}

export type Box = { x: number; y: number; width: number; height: number };
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Where the sprite's figure has its middle, in parts of the picture, and how many of the picture's pixels one of its own takes. */
export type SpritePlace = { x: number; y: number; times: number };

/** The sizes a sprite gets, in the picture's pixels for one of its own. */
export const TIMES = { least: 4, most: 32, step: 2 };
/** Kept free below a sprite that stands on the picture. */
const FLOOR = 0.06;

/** Kept free around a figure for the widest outline, 3 of its own pixels on each side, whichever outline it has. */
const withOutline = ({ width, height }: Size): Size => ({ width: width + 6, height: height + 6 });

/** The smallest size it gets. A group too large for the picture at the first step gets one more below it, the largest at which it is whole. */
export const least = (figure: Size, picture: Size) => Math.min(TIMES.least, picture.width / withOutline(figure).width, (picture.height * (1 - FLOOR)) / withOutline(figure).height);
/** The step that is closest, where `low` is the smallest size. */
export const nearest = (times: number, low: number) => (times < (low + TIMES.least) / 2 ? low : Math.round(times / TIMES.step) * TIMES.step);

/** The most of a picture's height that a figure takes, so that the ground below it and its outline above it stay on the picture. */
const MOST_HIGH = 0.88;
/**
 * The size at which the figure looks as large as in the tall picture, where it takes no more than this part of the height. Every shape is as wide in the
 * page as the tall one, or as high, and a photo behind it keeps its size too. Only a picture that is too low makes the figure smaller. The smallest size when none fits.
 */
function fit(figure: Size, picture: Size, part: number) {
  const { tall } = SIZES;
  const step = (times: number, to = Math.floor) => to(times / TIMES.step) * TIMES.step;
  const inTall = step(Math.min((tall.width * 0.86) / figure.width, (tall.height * part) / figure.height));
  const same = step(inTall * Math.max(picture.width / tall.width, picture.height / tall.height), Math.round);
  const most = step(Math.min((picture.width * 0.86) / figure.width, (picture.height * MOST_HIGH) / figure.height));
  return within(Math.min(same, most), least(figure, picture), TIMES.most);
}

/** Standing near the lower edge: in the middle, or beside the person whose middle in the photo is at `person`. A group takes the middle anyway. */
export function firstPlace(figure: Size, picture: Size, person?: number): SpritePlace {
  const beside = person !== undefined && figure.width < figure.height;
  const times = fit(figure, picture, beside ? 0.48 : 0.7);
  const half = Math.min(0.5, (withOutline(figure).width * times) / picture.width / 2); // beside somebody in a narrow picture, a group would stand half outside it
  return { x: !beside ? 0.5 : within(person > 0.55 ? 0.24 : 0.76, half, 1 - half), y: 1 - FLOOR - (figure.height * times) / picture.height / 2, times };
}

/** Moved by so many of the picture's pixels, and scaled around its middle, which stays on the picture. */
export function placeSprite(place: SpritePlace, picture: Size, by: { x?: number; y?: number; times?: number }, low = TIMES.least): SpritePlace {
  return {
    x: within(place.x + (by.x ?? 0) / picture.width, 0, 1),
    y: within(place.y + (by.y ?? 0) / picture.height, 0, 1),
    times: within(place.times * (by.times ?? 1), low, TIMES.most),
  };
}

export const spriteBox = ({ x, y, times }: SpritePlace, figure: Size, picture: Size): Box => {
  const [width, height] = [figure.width * times, figure.height * times];
  return { x: x * picture.width - width / 2, y: y * picture.height - height / 2, width, height };
};

/** The same place, but standing near the lower edge. */
export const onGround = (place: SpritePlace, figure: Size, picture: Size): SpritePlace => ({ ...place, y: 1 - FLOOR - (figure.height * place.times) / picture.height / 2 });

/** How far down the picture the figure's feet are, in parts of its height. */
export const feetOf = ({ y, times }: SpritePlace, figure: Size, picture: Size) => y + (figure.height * times) / picture.height / 2;

/** The same place in a picture that got another shape, higher up when the feet would be lower than the ground there. Feet that were lower before, at `feet`, may stay as low, and no head goes over the upper edge for it. */
export function keepFeet(place: SpritePlace, feet: number, figure: Size, picture: Size): SpritePlace {
  const half = (figure.height * place.times) / picture.height / 2;
  return { ...place, y: Math.min(place.y, Math.max(onGround(place, figure, picture).y, feet - half, half)) };
}

/** On the same ground as the others, in the middle of the widest free part, with pixels this large. Where none is wide enough it covers as little of them as it can, and least of all the first one, the visitor's own sprite. */
export function placeBeside(others: { place: SpritePlace; figure: Size }[], figure: Size, picture: Size, times: number): SpritePlace {
  const half = Math.min(0.5, (withOutline(figure).width * times) / picture.width / 2);
  const boxes = others.map(({ place, figure }) => ({ x: place.x, half: (figure.width * place.times) / picture.width / 2 }));
  const free = (x: number, box: { x: number; half: number }) => Math.abs(x - box.x) - box.half - half;
  const room = (x: number) => Math.min(x - half, 1 - half - x, ...boxes.map((box, i) => free(x, box) * (i || free(x, box) > 0 ? 1 : 2)));
  const spots = Array.from({ length: 101 }, (_, i) => half + (i / 100) * (1 - 2 * half));
  return onGround({ x: spots.reduce((best, x) => (room(x) > room(best) ? x : best)), y: 0, times }, figure, picture);
}

/** A picture cut close around what stands on this one, with the first one's pixels this large unless the picture gets longer than any other. `whole` is the figure with its shadow, in the same pixels. */
export function cutClose(all: { place: SpritePlace; figure: Box; whole: Box }[], picture: Size, times: number): { size: Size; places: SpritePlace[] } {
  const boxes = all.map(({ place, figure, whole }) => {
    const { x, y } = spriteBox(place, figure, picture);
    return { x: x + (whole.x - figure.x) * place.times, y: y + (whole.y - figure.y) * place.times, width: whole.width * place.times, height: whole.height * place.times };
  });
  const [left, top] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))];
  const [width, height] = [Math.max(...boxes.map((box) => box.x + box.width)) - left, Math.max(...boxes.map((box) => box.y + box.height)) - top];
  const scale = Math.min(times / all[0].place.times, LONGEST / Math.max(width, height));
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return { size, places: all.map(({ place }) => ({ x: (place.x * picture.width - left) / width, y: (place.y * picture.height - top) / height, times: place.times * scale })) };
}

/** Which point of the photo is in the middle of the picture, in parts of the photo, and how much larger it is than it has to be to fill the picture. */
export type PhotoPlace = { x: number; y: number; zoom: number };
/** As much of it as fits, and rather its upper part, where faces are. */
export const WHOLE: PhotoPlace = { x: 0.5, y: 0.35, zoom: 1 };
export const MOST_ZOOM = 5;

/** How many of the picture's pixels one of the photo's takes. */
const scale = (zoom: number, photo: Size, picture: Size) => Math.max(picture.width / photo.width, picture.height / photo.height) * zoom;

/** How something behind the sprite is moved: by so many of the picture's pixels, and scaled around a point, which is measured from the picture's middle. */
type Moving = { x?: number; y?: number; times?: number; around?: { x: number; y: number } };

/** Which point is in the picture's middle after that, in parts of what is behind. It always fills the picture, so the picture's edge is what crops it. `before` and `after` are how many of the picture's pixels one of its own takes. */
function pan(place: { x: number; y: number }, own: Size, picture: Size, { x = 0, y = 0, around = { x: 0, y: 0 } }: Moving, before: number, after: number) {
  const middle = (at: number, by: number, point: number, long: number, shown: number) => {
    const half = Math.min(0.5, shown / after / long / 2);
    return within(at + (point * (1 / before - 1 / after) - by / after) / long, half, 1 - half);
  };
  return { x: middle(place.x, x, around.x, own.width, picture.width), y: middle(place.y, y, around.y, own.height, picture.height) };
}

export function placePhoto(place: PhotoPlace, photo: Size, picture: Size, by: Moving): PhotoPlace {
  const zoom = within(place.zoom * (by.times ?? 1), 1, MOST_ZOOM);
  return { ...pan(place, photo, picture, by, scale(place.zoom, photo, picture), scale(zoom, photo, picture)), zoom };
}

export function photoBox(place: PhotoPlace, photo: Size, picture: Size): Box {
  const { x, y, zoom } = placePhoto(place, photo, picture, {}); // the picture can have got another shape since
  const times = scale(zoom, photo, picture);
  return { x: picture.width / 2 - x * photo.width * times, y: picture.height / 2 - y * photo.height * times, width: photo.width * times, height: photo.height * times };
}

/** The whole meadow, in its own pixels, and the row in it where the grass starts. */
export const MEADOW = { width: 480, height: 480, horizon: 270 };
/** Which point of the meadow is in the middle of the picture, in parts of the meadow, and how many of the picture's pixels one of its own takes. That is shown as a whole number, so that they stay square. */
export type MeadowPlace = { x: number; y: number; unit: number };
export const MOST_UNIT = 12;
/** The smallest at which the meadow still fills the picture. */
export const leastUnit = ({ width, height }: Size) => Math.ceil(Math.max(width / MEADOW.width, height / MEADOW.height));

/** Its middle, with more sky than grass. */
export function firstMeadow(picture: Size): MeadowPlace {
  const unit = 6;
  const rows = Math.ceil(picture.height / unit);
  return { x: 0.5, y: (MEADOW.horizon - Math.round(rows * 0.58) + rows / 2) / MEADOW.height, unit };
}

export function placeMeadow(place: MeadowPlace, picture: Size, by: Moving): MeadowPlace {
  const [least, before] = [leastUnit(picture), within(place.unit, leastUnit(picture), MOST_UNIT)];
  const unit = within(before * (by.times ?? 1), least, MOST_UNIT);
  return { ...pan(place, MEADOW, picture, by, Math.round(before), Math.round(unit)), unit };
}

/** The part of the meadow that the picture shows, in the meadow's pixels, enough of them to fill it. */
export function meadowBox(place: MeadowPlace, picture: Size): Box & { unit: number } {
  const at = placeMeadow(place, picture, {}); // the picture can have got another shape since
  const unit = Math.round(at.unit);
  const [width, height] = [Math.ceil(picture.width / unit), Math.ceil(picture.height / unit)];
  const start = (middle: number, long: number, shown: number) => within(Math.floor(middle * long - shown / 2 + 1e-6), 0, long - shown);
  return { x: start(at.x, MEADOW.width, width), y: start(at.y, MEADOW.height, height), width, height, unit };
}
