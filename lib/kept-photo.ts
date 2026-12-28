// The chosen photo while its visitor is on Stripe's page to buy coins. It stays in the browser, in this tab only, and goes when they are back or the tab closes.
import { small } from "./shrink";

const PLACE = "photo";

/** Keeps a photo that `shrink` made, in one entry with whose it is. False when the browser can't read it or has no room for it. */
export async function keepPhoto(photo: Blob, owner: string): Promise<boolean> {
  try {
    const address = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(photo);
    });
    sessionStorage.setItem(PLACE, `${owner} ${address}`);
    return true;
  } catch {
    return false;
  }
}

/** The photo, for its owner only. */
export function keptPhoto(owner: string): File | undefined {
  const kept = sessionStorage.getItem(PLACE);
  if (!kept?.startsWith(`${owner} `)) return undefined;
  const [, data] = kept.slice(owner.length + 1).match(/^data:image\/jpeg;base64,(.+)$/) ?? [];
  if (!data) return undefined;
  const photo = new File([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], "photo.jpg", { type: "image/jpeg" });
  small.add(photo);
  return photo;
}

export const forgetPhoto = () => sessionStorage.removeItem(PLACE);
