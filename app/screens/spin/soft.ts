/** How far a sticker stands out of its photo at most, in the page's own pixels. */
const ROOM = 60;
/** The soft copy needs no more pixels than this for one of the page's. */
const DOTS = 1.5;
const COPIES = 12;

/**
 * Draws each photo with its sticker once more, blurred up and down only, on the canvas in its tile. The spin then only fades between the two.
 * A live CSS filter would have to blur every photo again on every frame.
 */
export function soften(tiles: HTMLElement[], blur: number) {
  const drawn = new Map<string, HTMLCanvasElement>();
  for (const tile of tiles) {
    const canvas = tile.querySelector<HTMLCanvasElement>("canvas[data-soft]")!;
    const pictures = [...tile.querySelectorAll("img")];
    const key = pictures.map((picture) => picture.src).join(" ") + tile.offsetWidth;
    const context = Object.assign(canvas, { width: (tile.offsetWidth + 2 * ROOM) * DOTS, height: (tile.offsetHeight + 2 * ROOM) * DOTS }).getContext("2d")!;
    const same = drawn.get(key);
    if (same) context.drawImage(same, 0, 0);
    else smear(context, sharp(tile, pictures, canvas), blur * DOTS);
    drawn.set(key, canvas);
  }
}

function sharp(tile: HTMLElement, pictures: HTMLImageElement[], { width, height }: HTMLCanvasElement) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d")!;
  context.scale(DOTS, DOTS);
  context.translate(ROOM, ROOM);
  pictures.forEach((picture, i) => {
    let [left, top] = [0, 0];
    for (let one: HTMLElement | null = picture; one && one !== tile; one = one.offsetParent as HTMLElement | null) [left, top] = [left + one.offsetLeft, top + one.offsetTop];
    const { offsetWidth: wide, offsetHeight: high, naturalWidth, naturalHeight } = picture;
    context.save();
    if (i === 0) {
      // The photo fills its place, cut off evenly on both sides.
      context.beginPath();
      context.roundRect(left, top, wide, high, 9);
      context.clip();
      const times = Math.max(wide / naturalWidth, high / naturalHeight);
      context.drawImage(picture, left + (wide - naturalWidth * times) / 2, top + (high - naturalHeight * times) / 2, naturalWidth * times, naturalHeight * times);
    } else {
      context.imageSmoothingEnabled = false;
      context.drawImage(picture, left, top, wide, high);
    }
    context.restore();
  });
  return canvas;
}

/** The mean of copies that lie above and below each other, taken twice, which comes close to a real blur. */
function smear(context: CanvasRenderingContext2D, from: HTMLCanvasElement, blur: number) {
  const { width, height } = from;
  const once = Object.assign(document.createElement("canvas"), { width, height });
  const spread = blur * 2.45; // each of the two passes, for the same width as a Gaussian blur of this size
  for (const [to, source] of [[once.getContext("2d")!, from], [context, once]] as const) {
    to.globalCompositeOperation = "lighter"; // adds up see-through edges correctly
    to.globalAlpha = 1 / COPIES;
    for (let i = 0; i < COPIES; i++) to.drawImage(source, 0, (i / (COPIES - 1) - 0.5) * spread);
  }
}
