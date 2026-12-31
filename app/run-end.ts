import { useEffect, useEffectEvent } from "react";
import type { Box } from "@/lib/jev";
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
