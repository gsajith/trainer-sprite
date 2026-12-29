import { type MouseEvent, useEffect, useState } from "react";

/** Saves and shares a finished PNG. The file is there before the press, because a browser only opens its share sheet or the clipboard right after one. `copies` is for /screens: sharing only copies. */
export function useSaving(copies?: boolean) {
  const [shared, setShared] = useState<"copied" | "failed">();

  useEffect(() => {
    if (shared !== "copied") return;
    const timer = setTimeout(() => setShared(undefined), 700);
    return () => clearTimeout(timer);
  }, [shared]);

  /** A plain download, but on an iPhone or iPad the share sheet, whose Save Image puts the picture in Photos. */
  async function save(event: MouseEvent, { png, pngUrl }: { png: File; pngUrl: string }) {
    setShared(undefined);
    if (!downloadsToFiles() || !navigator.canShare?.({ files: [png] })) return;
    event.preventDefault();
    try {
      await navigator.share({ files: [png] });
    } catch (error) {
      if (!closedSheet(error)) Object.assign(document.createElement("a"), { href: pngUrl, download: png.name }).click();
    }
  }

  /** Through the device's own share sheet, or onto the clipboard where it has none. */
  async function share({ png }: { png: File }) {
    setShared(undefined);
    try {
      if (!copies && navigator.canShare?.({ files: [png] })) return await navigator.share({ files: [png] });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setShared("copied");
    } catch (error) {
      if (!closedSheet(error)) setShared("failed");
    }
  }

  return { shared, save, share };
}

export const SHARING_FAILED = "Sharing didn't work. Save the PNG instead.";

/** Closed without sharing, or pressed again while it was still open. Neither is a failure. */
const closedSheet = (error: unknown) => error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name);

/** iPhones and iPads put every download in Files, and no page can write to Photos. No feature gives them away, so this reads the browser's name, where an iPad calls itself a Mac. */
const downloadsToFiles = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
