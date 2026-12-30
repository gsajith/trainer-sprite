import type { Pixels } from "@/lib/sticker";

export function paint(canvas: HTMLCanvasElement, { width, height, data }: Pixels): HTMLCanvasElement {
  Object.assign(canvas, { width, height });
  canvas.getContext("2d")!.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}
