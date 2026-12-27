// Checks an uploaded photo without trusting what the browser did to it.
import sharp from "sharp";
import { LONGEST } from "./shrink";
import { pictureFormat } from "./upload";

/**
 * The photo as a new JPEG with no metadata, so a location can't pass through. Null for anything but a whole JPEG
 * of the size the page sends: the size is read from the header, before anything is decoded.
 */
export async function checkedPhoto(file: Buffer): Promise<Buffer | null> {
  if (pictureFormat(file) !== "jpeg") return null;
  try {
    const photo = sharp(file, { limitInputPixels: LONGEST ** 2 });
    const { width, height } = await photo.metadata();
    if (Math.max(width, height) > LONGEST) return null;
    return await photo.jpeg({ quality: 92 }).toBuffer();
  } catch {
    return null;
  }
}
