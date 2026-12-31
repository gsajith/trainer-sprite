import type { MouseEvent } from "react";
import { tellVisit } from "@/lib/visit";

/** A press on the link to a finished PNG: a plain download, but on an iPhone or iPad the share sheet, whose Save Image puts the picture in Photos. The file is there before the press, because a browser only opens its share sheet right after one. */
export async function save(event: MouseEvent, { png, pngUrl }: { png: File; pngUrl: string }) {
  if (!downloadsToFiles() || !navigator.canShare?.({ files: [png] })) return tellVisit("sprite saved", { file: "png" });
  event.preventDefault();
  tellVisit("share sheet opened");
  try {
    await navigator.share({ files: [png] });
    tellVisit("sprite shared");
  } catch (error) {
    if (closedSheet(error)) return;
    Object.assign(document.createElement("a"), { href: pngUrl, download: png.name }).click();
    tellVisit("sprite saved", { file: "png" });
  }
}

/** Closed without sharing, or pressed again while it was still open. Neither is a failure. */
const closedSheet = (error: unknown) => error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name);

/** iPhones and iPads put every download in Files, and no page can write to Photos. No feature gives them away, so this reads the browser's name, where an iPad calls itself a Mac. */
const downloadsToFiles = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
