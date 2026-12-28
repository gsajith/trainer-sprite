// Checks an uploaded photo without trusting what the browser did to it.
import sharp from "sharp";
import type { Box } from "./jev";
import { LONGEST, SHORTEST } from "./shrink";
import { pictureFormat } from "./upload";

/**
 * The photo as a new JPEG with no metadata, so a location can't pass through. Null for anything but a whole JPEG
 * of the size the page sends: the size is read from the header, before anything is decoded.
 */
export async function checkedPhoto(file: Buffer): Promise<Buffer | null> {
  if (pictureFormat(file) !== "jpeg") return null;
  try {
    const photo = sharp(file);
    const { width, height } = await photo.metadata();
    if (Math.max(width, height) > LONGEST) return null;
    return await photo.jpeg({ quality: 92 }).toBuffer();
  } catch {
    return null;
  }
}

/** The part of the photo with one person in it, with some room around them, for a photo of several. The photo is one checkedPhoto made. */
export async function cropTo(photo: Buffer, { top, bottom, left, right }: Box): Promise<Buffer> {
  const { width, height } = await sharp(photo).metadata();
  const [wide, high] = [(right - left) * width, (bottom - top) * height];
  const room = 0.05 * Math.max(wide, high);
  // Jev refuses a side under SHORTEST, so a narrow crop takes in more, as far as the photo has it.
  const span = (from: number, size: number, most: number) => {
    const length = Math.min(most, Math.max(size + 2 * room, SHORTEST));
    const start = Math.min(Math.max(from + size / 2 - length / 2, 0), most - length);
    return [Math.round(start), Math.floor(length)];
  };
  const [x, cropWidth] = span(left * width, wide, width);
  const [y, cropHeight] = span(top * height, high, height);
  return sharp(photo).extract({ left: x, top: y, width: cropWidth, height: cropHeight }).jpeg({ quality: 92 }).toBuffer();
}
