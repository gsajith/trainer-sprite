import { expect, test } from "vitest";
import { CANVASES } from "./fake-sprite";
import { cutClose, firstMeadow, firstPlace, keepFeet, least, leastUnit, MEADOW, meadowBox, MOST_UNIT, MOST_ZOOM, nearest, photoBox, type PictureShape, pictureSize, placeBeside, placeMeadow, placePhoto, placeSprite, sizeOnPhoto, spriteBox, type SpritePlace, TIMES, WHOLE } from "./scene";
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

/** The figures of every canvas, as large as they can be. */
const FIGURES = Object.entries(CANVASES);

test.each(FIGURES.flatMap(([name, figure]) => (["tall", "square", "wide"] as const).map((shape) => [name, shape, figure] as const)))("the %s sprite starts inside a %s picture, and can get smaller or larger", (_name, shape, figure) => {
  const picture = pictureSize(shape);
  const low = least(figure, picture);
  for (const person of [undefined, 0.2, 0.8]) {
    const place = firstPlace(figure, picture, person);
    const { x, y, width, height } = spriteBox(place, figure, picture);
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(picture.width);
    expect(y + height).toBeLessThanOrEqual(picture.height);
    expect(place.times).toBe(nearest(place.times, low));
    expect(placeSprite(place, picture, { times: 0.001 }, low).times).toBe(low);
    expect(placeSprite(place, picture, { times: 1000 }, low).times).toBe(TIMES.most);
  }
});

/** A phone's screenshot, 9 by 16, and a panorama. */
const THIN: Size[] = [{ width: 738, height: 1600 }, { width: 900, height: 1600 }, { width: 1600, height: 533 }];

test.each(FIGURES.flatMap(([name, figure]) => THIN.map((picture) => [name, picture.width, picture.height, figure] as const)))("the %s sprite starts whole in a picture of %i x %i, and its smallest size fits with the widest outline", (_name, width, height, figure) => {
  const picture = { width, height };
  for (const person of [undefined, 0.2, 0.8]) {
    const box = spriteBox(firstPlace(figure, picture, person), figure, picture);
    expect(Math.min(box.x, box.y)).toBeGreaterThan(-0.001);
    expect(box.x + box.width).toBeLessThan(width + 0.001);
    expect(box.y + box.height).toBeLessThan(height + 0.001);
  }
  const small = least(figure, picture);
  expect(small).toBeLessThanOrEqual(TIMES.least);
  expect((figure.width + 6) * small).toBeLessThan(width + 0.001);
  expect((figure.height + 6) * small).toBeLessThan(height + 0.001);
});

test("sizes go in steps of 2 from 4, and a group too large at 4 gets one smaller step", () => {
  expect([3, 4, 4.9, 5.1, 7, 31.2].map((times) => nearest(times, 4))).toEqual([4, 4, 4, 6, 8, 32]);
  expect([2.5, 3.2, 3.3, 4.9, 5.1].map((times) => nearest(times, 2.5))).toEqual([2.5, 2.5, 4, 4, 6]);
});

test("one person starts beside the person in the photo, and a group in the middle", () => {
  const [picture, person, group] = [pictureSize("tall"), { width: 40, height: 80 }, { width: 150, height: 100 }];
  expect(firstPlace(person, picture, 0.8).x).toBeLessThan(0.5);
  expect(firstPlace(person, picture, 0.2).x).toBeGreaterThan(0.5);
  expect(firstPlace(person, picture).x).toBe(0.5);
  expect(firstPlace(group, picture, 0.8).x).toBe(0.5);
});

test("a sprite scales around its middle, and its middle stays on the picture", () => {
  const picture = pictureSize("tall");
  const place = { x: 0.3, y: 0.6, times: 4 };
  expect(placeSprite(place, picture, { times: 1.37 })).toEqual({ x: 0.3, y: 0.6, times: 4 * 1.37 });
  expect(placeSprite(place, picture, { x: 108, y: -135 })).toEqual({ x: 0.4, y: 0.5, times: 4 });
  expect(placeSprite(place, picture, { x: -9999, y: 9999 })).toMatchObject({ x: 0, y: 1 });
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

const TWO = { width: 50, height: 60 };
test("a buddy starts on the sprite's ground, beside it where there is room", () => {
  for (const shape of ["tall", "square", "wide"] as const)
    for (const person of [undefined, 0.2, 0.8]) {
      const picture = pictureSize(shape);
      const first = { place: { ...firstPlace(TWO, picture, person), times: 6 }, figure: TWO };
      const [one, other] = [spriteBox(first.place, TWO, picture), spriteBox(placeBeside([first], TWO, picture, 6), TWO, picture)];
      expect(other.x >= one.x + one.width || other.x + other.width <= one.x).toBe(true);
      expect(other.y + other.height).toBeCloseTo(picture.height * 0.94, 6);
    }
});

test("six buddies stay on the picture, each in a place of its own", () => {
  const picture = pictureSize("tall");
  const all = [{ place: { ...firstPlace(TWO, picture), times: 6 }, figure: TWO }];
  for (let i = 0; i < 6; i++) {
    const place = placeBeside(all, TWO, picture, 6);
    const { x, width } = spriteBox(place, TWO, picture);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(picture.width);
    expect(all.map((one) => one.place.x)).not.toContain(place.x);
    all.push({ place, figure: TWO });
  }
});

test("a picture cut close touches what stands on it on every side, and keeps them as they stood to each other", () => {
  const picture = pictureSize("tall");
  const figure = { x: 3, y: 3, width: 40, height: 60 };
  const whole = { x: 0, y: 0, width: 47, height: 67 };
  const cut = (places: SpritePlace[], times: number) => cutClose(places.map((place) => ({ place, figure, whole })), picture, times);
  const places = [{ x: 0.3, y: 0.7, times: 4 }, { x: 0.8, y: 0.6, times: 8 }];
  const { size, places: after } = cut(places, 6);
  expect(after.map(({ times }) => times)).toEqual([6, 12]);
  expect((after[1].x - after[0].x) * size.width).toBeCloseTo(0.5 * picture.width * 1.5, 0);
  const boxes = after.map((place) => {
    const { x, y } = spriteBox(place, figure, size);
    return { left: x - 3 * place.times, top: y - 3 * place.times, right: x + 44 * place.times, bottom: y + 64 * place.times };
  });
  expect(Math.min(...boxes.map(({ left }) => left))).toBeCloseTo(0, 0);
  expect(Math.min(...boxes.map(({ top }) => top))).toBeCloseTo(0, 0);
  expect(Math.max(...boxes.map(({ right }) => right))).toBeCloseTo(size.width, 0);
  expect(Math.max(...boxes.map(({ bottom }) => bottom))).toBeCloseTo(size.height, 0);
  expect(Math.max(...Object.values(cut(places, 32).size))).toBe(1600); // no longer than any other picture
});

test("the meadow fills the picture with square pixels wherever it is moved and however it is scaled", () => {
  for (const shape of ["tall", "square", "wide"] as const) {
    const picture = pictureSize(shape);
    let place = firstMeadow(picture);
    expect(meadowBox(place, picture).unit).toBe(6);
    for (const by of [{ x: 9999 }, { times: 3 }, { x: -9999, y: 9999 }, { times: 0.4, around: { x: 300, y: -200 } }, { times: 99 }, { y: -9999 }, { times: 0.001 }]) {
      place = placeMeadow(place, picture, by);
      const { x, y, width, height, unit } = meadowBox(place, picture);
      expect([x, y, unit].every(Number.isInteger)).toBe(true);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(MEADOW.width);
      expect(y + height).toBeLessThanOrEqual(MEADOW.height);
      expect(width * unit).toBeGreaterThanOrEqual(picture.width);
      expect(height * unit).toBeGreaterThanOrEqual(picture.height);
      expect(unit).toBeGreaterThanOrEqual(leastUnit(picture));
      expect(unit).toBeLessThanOrEqual(MOST_UNIT);
    }
  }
});

test("a figure too large for a picture of another shape isn't lifted over its upper edge", () => {
  const [figure, wide] = [{ width: 40, height: 72 }, pictureSize("wide")];
  const top = (place: SpritePlace) => spriteBox(place, figure, wide).y;
  for (const times of [14, 16, 28]) {
    const low = { x: 0.5, y: 1, times };
    expect(top(keepFeet(low, 0.9, figure, wide))).toBeCloseTo(Math.min(0, top(low)), 6);
    const high = { x: 0.5, y: 0.1, times };
    expect(keepFeet(high, 0.9, figure, wide)).toEqual(high); // it was over the edge already
  }
});
