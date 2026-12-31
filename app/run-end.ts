import { useEffect, useEffectEvent } from "react";
import type { Box } from "@/lib/jev";
import type { OwnSprite } from "@/lib/runs";
import type { SpriteError, SpriteReply } from "@/lib/sprite-api";
import type { State } from "./sprite-screen";

export const failed = (error: SpriteError, wait?: number): State => ({ step: "error", error, ...(wait && { wait }) });

/** What the machine shows after this reply. */
export function shown(reply: SpriteReply, saved = false, person?: Box): State {
  if ("error" in reply) return failed(reply.error, "wait" in reply ? reply.wait : undefined);
  if ("warning" in reply) return { step: "warned", warning: reply.warning };
  if (reply.state === "running") return { step: "drawing", run: reply.run, person };
  return { step: "done", run: reply.run, sprite: reply.sprite, scaled: reply.scaled, until: reply.until, saved, person };
}

/** Asks how a run goes until it has ended. The server draws whether or not a page is open. */
export function useEnd(run: string | undefined, onEnd: (end: SpriteReply) => void) {
  const ends = useEffectEvent(onEnd);
  useEffect(() => {
    if (!run) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    const again = () => {
      timer = setTimeout(async () => {
        const end = await look(run, ++looks);
        if (gone) return;
        if (end) ends(end);
        else again();
      }, 2000);
    };
    again();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [run]);
}

/** The runs in the box that have no sprite yet, for `useOthers`. */
export const beingMade = (sprites: OwnSprite[]) => sprites.filter((one) => !one.size).map((one) => one.run).join();

/** Reads the page again with `refresh` whenever one of these runs has ended, until none is left. */
export function useOthers(runs: string, refresh: () => void) {
  useEffect(() => {
    if (!runs) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      timer = setTimeout(async () => {
        const ends = await Promise.all(runs.split(",").map((one) => look(one)));
        if (gone) return;
        if (ends.some(Boolean)) refresh();
        again();
      }, 4000);
    };
    again();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [runs, refresh]);
}

/** How the run ended. Undefined while it runs, and while there is no answer: the drawing goes on without one. */
export async function look(run: string, looks = Infinity): Promise<SpriteReply | undefined> {
  try {
    const response = await fetch(`/api/sprite?run=${run}`);
    // Unknown at first can mean that the server is still checking the photo, which takes up to 20 seconds. The page looks every 2.
    if (response.status >= 500 || (response.status === 404 && looks < 12)) return undefined;
    const reply = (await response.json()) as SpriteReply;
    return "state" in reply && reply.state === "running" ? undefined : reply;
  } catch {
    return undefined;
  }
}
