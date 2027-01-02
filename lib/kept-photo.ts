// The chosen photo while its visitor is on other pages of the site, in memory, and while they are on Stripe's page to buy coins. Then it stays in the browser, in this tab only, and goes when they are back or the tab closes.
import { shrink, small } from "./shrink";

/** For a checkout from the pack keys. */
const PLACE = "photo";
/** For one from the page of packs or the one with the prices. Apart, because backing out of it leaves an earlier one from the pack keys as it was. */
const PACKS_PLACE = "photo-coins-page";

/** The photo as an address that holds all of it. */
const addressOf = (photo: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });

/** Keeps a photo that `shrink` made, in one entry with whose it is. False when the browser can't read it or has no room for it. */
export async function keepPhoto(photo: Blob, owner: string): Promise<boolean> {
  try {
    sessionStorage.setItem(PLACE, `${owner} ${await addressOf(photo)}`);
    return true;
  } catch {
    return false;
  }
}

/** The photo, for its owner only. */
export function keptPhoto(owner: string, place = PLACE): File | undefined {
  const kept = sessionStorage.getItem(place);
  if (!kept?.startsWith(`${owner} `)) return undefined;
  const [, data] = kept.slice(owner.length + 1).match(/^data:image\/jpeg;base64,(.+)$/) ?? [];
  if (!data) return undefined;
  const photo = new File([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], "photo.jpg", { type: "image/jpeg" });
  small.add(photo);
  return photo;
}

export const forgetPhoto = () => sessionStorage.removeItem(PLACE);

export type Chosen = { file: File; /** Who chose it. */ by: string };
/** The photo that is chosen and not used, also while another page of the site is there. */
let chosen: Chosen | undefined;
export const chosenPhoto = (owner: string) => (chosen?.by === owner ? chosen : undefined);
/** What is kept for a checkout from the packs is always of this photo, or gone. */
export function choosePhoto(next?: Chosen) {
  if (next?.file !== chosen?.file) forgetPacksPhoto();
  chosen = next;
}

/** Makes the chosen photo ready for a checkout from the packs. What this gives keeps it, at once, unless it isn't the chosen one any more. Undefined without a photo that can be kept, and the purchase goes on. */
export async function readyPhoto(owner: string): Promise<(() => void) | undefined> {
  const mine = chosenPhoto(owner);
  if (!mine) return undefined;
  try {
    const photo = await shrink(mine.file);
    if (typeof photo === "string") return undefined;
    const address = await addressOf(photo);
    return () => {
      if (chosen?.file !== mine.file || chosen.by !== owner) return;
      try {
        sessionStorage.setItem(PACKS_PLACE, `${owner} ${address}`);
      } catch {} // no room for it
    };
  } catch {
    return undefined;
  }
}

/** The photo of a checkout from the packs, for its owner, who is back on a page that has just loaded. Nobody gets it a second time. Not while this page has one: then the browser hasn't left yet. */
export function photoBack(owner: string): File | undefined {
  if (chosen) return undefined;
  const photo = keptPhoto(owner, PACKS_PLACE);
  forgetPacksPhoto();
  return photo;
}
export const forgetPacksPhoto = () => sessionStorage.removeItem(PACKS_PLACE);

/** On every page but the home page, which takes it itself: the photo of somebody else goes, and one that is back from a checkout waits in memory again. */
export function bringPhoto(visitor: string) {
  if (chosen && chosen.by !== visitor) choosePhoto();
  const file = photoBack(visitor);
  if (file) choosePhoto({ file, by: visitor });
}

/** The member goes. */
export function forgetPhotos() {
  choosePhoto();
  forgetPacksPhoto();
}
