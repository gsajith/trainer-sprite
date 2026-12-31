import { useEffect, useLayoutEffect, useRef } from "react";
import { isStill } from "./reshape";

/** An element whose height goes softly from what it was on the screen to its new one, each time that `what` it shows changes. */
export function useGlide<T extends HTMLElement>(duration: number, what: unknown[]) {
  const part = useRef<T>(null);
  const tall = useRef(0);
  const last = useRef<Animation>(undefined);
  useLayoutEffect(() => {
    last.current?.cancel(); // or what it measures is still on its way
    const [before, after] = [tall.current, part.current!.offsetHeight];
    if (before && after && before !== after && !isStill()) last.current = part.current!.animate({ height: [`${before}px`, `${after}px`] }, { duration, easing: "ease-in-out" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, what);
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => (tall.current = contentRect.height));
    watch.observe(part.current!);
    return () => watch.disconnect();
  }, []);
  return part;
}
