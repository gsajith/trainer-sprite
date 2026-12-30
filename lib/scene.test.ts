import { expect, test } from "vitest";
import { CANVASES } from "./fake-sprite";
import { firstPlace, least, MOST_ZOOM, mostTimes, photoBox, type PictureShape, pictureSize, placePhoto, placeSprite, sizeOnPhoto, spriteBox, WHOLE } from "./scene";
import type { Size } from "./sprite-size";

const SHAPES: PictureShape[] = ["tall", "square", "wide", "photo"];
/** Upright, wide, small, and as narrow as a photo comes. */
const PHOTOS: Size[] = [{ width: 1600, height: 2133 }, { width: 2400, height: 1600 }, { width: 300, height: 400 }, { width: 700, height: 1600 }];

test.each(PHOTOS.flatMap((photo) => SHAPES.map((shape) => [photo.width, photo.height, shape] as const)))("a photo of %i x %i saved %s has no pixel stretched, and keeps the shape", (width, height, shape) => {
  const photo = { width, height };
  const [whole, saved] = [pictureSize(shape, photo), sizeOnPhoto(shape, photo)];
  expect(saved.width).toBeLessThanOrEqual(whole.width);
  expect(saved.width / saved.height).toBeCloseTo(whole.width / whole.height, 1);
  // At no zoom, one of the photo's pixels takes one of the file's or less.
  expect(photoBox(WHOLE, photo, saved).width).toBeLessThanOrEqual(width + 1);
});

test("a photo with more pixels than the picture is saved at the picture's size, and a small one at its own", () => {
  expect(sizeOnPhoto("tall", { width: 1600, height: 2133 })).toEqual({ width: 1080, height: 1350 });
  expect(sizeOnPhoto("square", { width: 300, height: 400 })).toEqual({ width: 300, height: 300 });
  expect(sizeOnPhoto("photo", { width: 300, height: 400 })).toEqual({ width: 300, height: 400 });
});

/** The figures of every canvas, as large as they can be: with the widest outline and the shadow. */
const FIGURES = Object.entries(CANVASES).map(([name, { width, height }]) => [name, { width: width + 8, height: height + 8 }] as const);

test.each(FIGURES.flatMap(([name, figure]) => (["tall", "square", "wide"] as const).map((shape) => [name, shape, figure] as const)))("the %s sprite starts inside a %s picture, at three times its own size or more, and can get smaller or larger", (_name, shape, figure) => {
  const picture = pictureSize(shape);
  for (const person of [undefined, 0.2, 0.8]) {
    const place = firstPlace(figure, picture, person);
    const { x, y, width, height } = spriteBox(place, figure, picture);
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(picture.width);
    expect(y + height).toBeLessThanOrEqual(picture.height);
    expect(place.times).toBeGreaterThanOrEqual(3);
    expect(placeSprite(place, figure, picture, { times: 0.001 }).times).toBe(3);
    expect(placeSprite(place, figure, picture, { times: 1000 }).times).toBe(mostTimes(figure, picture));
  }
});

/** A phone's screenshot, 9 by 16, and a panorama. */
const THIN: Size[] = [{ width: 738, height: 1600 }, { width: 900, height: 1600 }, { width: 1600, height: 533 }];

test.each(FIGURES.flatMap(([name, figure]) => THIN.map((picture) => [name, picture.width, picture.height, figure] as const)))("the %s sprite starts whole in a picture of %i x %i, and its smallest size fits", (_name, width, height, figure) => {
  const picture = { width, height };
  for (const person of [undefined, 0.2, 0.8]) {
    const box = spriteBox(firstPlace(figure, picture, person), figure, picture);
    expect(Math.min(box.x, box.y)).toBeGreaterThan(-0.001);
    expect(box.x + box.width).toBeLessThan(width + 0.001);
    expect(box.y + box.height).toBeLessThan(height + 0.001);
  }
  const small = least(figure, picture);
  const room = Math.min(width / figure.width, (height * 0.94) / figure.height);
  expect(small).toBe(Math.min(3, room));
});

test("one person starts beside the person in the photo, and a group in the middle", () => {
  const [picture, person, group] = [pictureSize("tall"), { width: 40, height: 80 }, { width: 150, height: 100 }];
  expect(firstPlace(person, picture, 0.8).x).toBeLessThan(0.5);
  expect(firstPlace(person, picture, 0.2).x).toBeGreaterThan(0.5);
  expect(firstPlace(person, picture).x).toBe(0.5);
  expect(firstPlace(group, picture, 0.8).x).toBe(0.5);
});

test("a sprite scales around its middle, and its middle stays on the picture", () => {
  const [figure, picture] = [{ width: 40, height: 80 }, pictureSize("tall")];
  const place = { x: 0.3, y: 0.6, times: 4 };
  expect(placeSprite(place, figure, picture, { times: 1.37 })).toEqual({ x: 0.3, y: 0.6, times: 4 * 1.37 });
  expect(placeSprite(place, figure, picture, { x: 108, y: -135 })).toEqual({ x: 0.4, y: 0.5, times: 4 });
  expect(placeSprite(place, figure, picture, { x: -9999, y: 9999 })).toMatchObject({ x: 0, y: 1 });
});

test("a photo fills the picture wherever it is moved and however it is scaled", () => {
  for (const photo of PHOTOS)
    for (const shape of SHAPES) {
      const picture = pictureSize(shape, photo);
      let place = WHOLE;
      for (const by of [{ x: 9999 }, { times: 3 }, { x: -9999, y: 9999 }, { times: 0.4, around: { x: 300, y: -200 } }, { times: 99 }, { y: -9999 }, { times: 0.001 }]) {
        place = placePhoto(place, photo, picture, by);
        const { x, y, width, height } = photoBox(place, photo, picture);
        expect(Math.max(x, y)).toBeLessThan(0.001);
        expect(x + width).toBeGreaterThan(picture.width - 0.001);
        expect(y + height).toBeGreaterThan(picture.height - 0.001);
        expect(place.zoom).toBeGreaterThanOrEqual(1);
        expect(place.zoom).toBeLessThanOrEqual(MOST_ZOOM);
      }
    }
});

test("what is under the pointer stays there while the photo is scaled", () => {
  const [photo, picture, around] = [PHOTOS[0], pictureSize("tall"), { x: 120, y: -80 }];
  const under = (place: typeof WHOLE) => {
    const box = photoBox(place, photo, picture);
    return [(picture.width / 2 + around.x - box.x) / box.width, (picture.height / 2 + around.y - box.y) / box.height];
  };
  const before = placePhoto(WHOLE, photo, picture, { times: 2 });
  const after = placePhoto(before, photo, picture, { times: 1.5, around });
  under(after).forEach((at, i) => expect(at).toBeCloseTo(under(before)[i], 6));
});
