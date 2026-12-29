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

export type Box = { x: number; y: number; width: number; height: number };
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Where the sprite's figure has its middle, in parts of the picture, and how many of the picture's pixels one of its own takes. */
export type SpritePlace = { x: number; y: number; times: number };

/** Standing near the lower edge, as large as looks good. */
export function firstPlace(figure: Size, picture: Size): SpritePlace {
  const times = Math.max(1, Math.floor(Math.min((picture.width * 0.86) / figure.width, (picture.height * 0.7) / figure.height)));
  return { x: 0.5, y: 0.92 - (figure.height * times) / picture.height / 2, times };
}

/** Moved by so many of the picture's pixels, and always a whole number of times its size. Its middle stays on the picture. */
export function placeSprite(place: SpritePlace, figure: Size, picture: Size, by: { x?: number; y?: number; times?: number }): SpritePlace {
  const most = firstPlace(figure, picture).times * 3;
  return {
    x: within(place.x + (by.x ?? 0) / picture.width, 0, 1),
    y: within(place.y + (by.y ?? 0) / picture.height, 0, 1),
    times: within(Math.round(by.times ?? place.times), 1, most),
  };
}

export const spriteBox = ({ x, y, times }: SpritePlace, figure: Size, picture: Size): Box => {
  const [width, height] = [figure.width * times, figure.height * times];
  return { x: Math.round(x * picture.width - width / 2), y: Math.round(y * picture.height - height / 2), width, height };
};

/** Which point of the photo is in the middle of the picture, in parts of the photo, and how much larger it is than it has to be to fill the picture. */
export type PhotoPlace = { x: number; y: number; zoom: number };
/** As much of it as fits, and rather its upper part, where faces are. */
export const WHOLE: PhotoPlace = { x: 0.5, y: 0.35, zoom: 1 };
const MOST_ZOOM = 8;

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
