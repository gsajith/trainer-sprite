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

const LEAST = 3;
/** Kept free below a sprite that stands on the picture. */
const FLOOR = 0.06;

/** The smallest a sprite gets, in the picture's pixels for one of its own. In a picture too long and thin for a large group at that, as large as still fits. */
export const least = (figure: Size, picture: Size) => Math.min(LEAST, picture.width / figure.width, (picture.height * (1 - FLOOR)) / figure.height);

/** The largest whole number of times at which the figure takes no more than this part of the picture's height, and fits its width. */
const fit = (figure: Size, picture: Size, part: number) => Math.max(least(figure, picture), Math.floor(Math.min((picture.width * 0.86) / figure.width, (picture.height * part) / figure.height)));
export const mostTimes = (figure: Size, picture: Size) => fit(figure, picture, 0.7) * 3;

/** Standing near the lower edge: in the middle, or beside the person whose middle in the photo is at `person`. A group takes the middle anyway. */
export function firstPlace(figure: Size, picture: Size, person?: number): SpritePlace {
  const beside = person !== undefined && figure.width < figure.height;
  const times = fit(figure, picture, beside ? 0.48 : 0.7);
  const half = (figure.width * times) / picture.width / 2; // beside somebody in a narrow picture, a group would stand half outside it
  return { x: !beside ? 0.5 : within(person > 0.55 ? 0.24 : 0.76, half, 1 - half), y: 1 - FLOOR - (figure.height * times) / picture.height / 2, times };
}

/** The smallest and the largest that all of these get, so that one size means the same for each. */
export const limits = (figures: Size[], picture: Size) => ({ low: Math.max(...figures.map((figure) => least(figure, picture))), most: Math.min(...figures.map((figure) => mostTimes(figure, picture))) });

/** Moved by so many of the picture's pixels, and scaled around its middle, which stays on the picture. */
export function placeSprite(place: SpritePlace, figure: Size, picture: Size, by: { x?: number; y?: number; times?: number }, { low, most } = limits([figure], picture)): SpritePlace {
  return {
    x: within(place.x + (by.x ?? 0) / picture.width, 0, 1),
    y: within(place.y + (by.y ?? 0) / picture.height, 0, 1),
    times: within(within(place.times, low, most) * (by.times ?? 1), low, most),
  };
}

export const spriteBox = ({ x, y, times }: SpritePlace, figure: Size, picture: Size): Box => {
  const [width, height] = [figure.width * times, figure.height * times];
  return { x: x * picture.width - width / 2, y: y * picture.height - height / 2, width, height };
};

/** Beside a sprite that stands at `other`, on the side with more room and on the same ground, with pixels as large as the sprite's where that fits. */
export function placeBeside(other: SpritePlace, figure: Size, picture: Size): SpritePlace {
  const times = Math.max(least(figure, picture), Math.min(other.times, Math.floor(picture.width / figure.width)));
  const half = (figure.width * times) / picture.width / 2;
  return { x: within(other.x > 0.5 ? 0.2 : 0.8, half, 1 - half), y: 1 - FLOOR - (figure.height * times) / picture.height / 2, times };
}

/** A picture cut close around what stands on this one, with the first one's pixels this large unless the picture gets longer than any other. */
export function cutClose(all: { place: SpritePlace; figure: Size }[], picture: Size, times: number): { size: Size; places: SpritePlace[] } {
  const boxes = all.map(({ place, figure }) => spriteBox(place, figure, picture));
  const [left, top] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))];
  const [width, height] = [Math.max(...boxes.map((box) => box.x + box.width)) - left, Math.max(...boxes.map((box) => box.y + box.height)) - top];
  const scale = Math.min(times / all[0].place.times, LONGEST / Math.max(width, height));
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return { size, places: boxes.map((box, i) => ({ x: (box.x + box.width / 2 - left) / width, y: (box.y + box.height / 2 - top) / height, times: all[i].place.times * scale })) };
}

/** Which point of the photo is in the middle of the picture, in parts of the photo, and how much larger it is than it has to be to fill the picture. */
export type PhotoPlace = { x: number; y: number; zoom: number };
/** As much of it as fits, and rather its upper part, where faces are. */
export const WHOLE: PhotoPlace = { x: 0.5, y: 0.35, zoom: 1 };
export const MOST_ZOOM = 5;

/** How many of the picture's pixels one of the photo's takes. */
const scale = (zoom: number, photo: Size, picture: Size) => Math.max(picture.width / photo.width, picture.height / photo.height) * zoom;

/** Moved by so many of the picture's pixels and scaled around a point, which is measured from the picture's middle. The photo always fills the picture, so the picture's edge is what crops it. */
export function placePhoto(place: PhotoPlace, photo: Size, picture: Size, { x = 0, y = 0, times = 1, around = { x: 0, y: 0 } }: { x?: number; y?: number; times?: number; around?: { x: number; y: number } }): PhotoPlace {
  const zoom = within(place.zoom * times, 1, MOST_ZOOM);
  const [before, after] = [scale(place.zoom, photo, picture), scale(zoom, photo, picture)];
  const middle = (at: number, by: number, point: number, long: number, shown: number) => {
    const half = Math.min(0.5, shown / after / long / 2);
    return within(at + (point * (1 / before - 1 / after) - by / after) / long, half, 1 - half);
  };
  return { x: middle(place.x, x, around.x, photo.width, picture.width), y: middle(place.y, y, around.y, photo.height, picture.height), zoom };
}

export function photoBox(place: PhotoPlace, photo: Size, picture: Size): Box {
  const { x, y, zoom } = placePhoto(place, photo, picture, {}); // the picture can have got another shape since
  const times = scale(zoom, photo, picture);
  return { x: picture.width / 2 - x * photo.width * times, y: picture.height / 2 - y * photo.height * times, width: photo.width * times, height: photo.height * times };
}
