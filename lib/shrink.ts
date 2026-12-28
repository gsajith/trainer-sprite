// The classifier takes sides of 280 to 1568 pixels and charges by the pixel, so photos are sent under the largest size.
export const LONGEST = 1152;
export const SHORTEST = 280;
/** Under this nobody can be made out, however large it is sent. */
const TOO_SMALL = 200;

/** The size to send a photo at, or null when it is too small, or too long and thin to fit. */
export function sendSize(width: number, height: number): { width: number; height: number } | null {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (short < TOO_SMALL) return null;
  const scale = Math.min(LONGEST / long, Math.max(1, SHORTEST / short));
  if (Math.round(short * scale) < SHORTEST) return null;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export const NOT_A_PHOTO = "That file can't be read as a photo. Try a JPEG or PNG.";

/** Photos that have been through `shrink`. Another time would cost quality and change their bytes, by which the server knows the same photo again. */
export const small = new WeakSet<Blob>();

/** A smaller, upright JPEG with no location data, or why there is none. */
export async function shrink(file: File): Promise<Blob | "not-a-photo" | "refused"> {
  if (small.has(file)) return file;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return "not-a-photo";
  const size = sendSize(picture.width, picture.height);
  if (!size) return "refused";
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // behind a transparent PNG, which would turn black
  context.fillRect(0, 0, size.width, size.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, size.width, size.height);
  picture.close();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? "not-a-photo"), "image/jpeg", 0.9));
}
