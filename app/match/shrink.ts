// The classifier takes sides of 280 to 1568 pixels.
// Pictures cost by the pixel, and version C has to fit the photo and every sprite in 32,000 tokens,
// so the photo gets less than the most.
const LONGEST = 1152;
const SHORTEST = 280;

/** The size to send a photo at, or null when it is too long and thin to fit. */
export function sendSize(width: number, height: number): { width: number; height: number } | null {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(LONGEST / long, Math.max(1, SHORTEST / short));
  if (Math.round(short * scale) < SHORTEST) return null;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** A smaller, upright JPEG with no location data, or null when the file isn't a usable picture. */
export async function shrink(file: File): Promise<Blob | null> {
  const picture = await createImageBitmap(file).catch(() => null);
  const size = picture && sendSize(picture.width, picture.height);
  if (!size) return null;
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // behind a transparent PNG, which would turn black
  context.fillRect(0, 0, size.width, size.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, size.width, size.height);
  picture.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
}
