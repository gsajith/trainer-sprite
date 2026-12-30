import { type RefObject, useEffect, useEffectEvent, useRef } from "react";

type Point = { x: number; y: number };
/** Safari's own event for a pinch on a trackpad. Its scale counts from the start of the pinch. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

const APART = 250; // milliseconds without a turn of the wheel, after which the next one is a new pinch

/**
 * A pinch on a trackpad, over an element, which keeps the page itself from zooming there. `begin` hears where each one
 * starts, `pinch` how many times larger every step makes it. Chrome and Firefox send it as a wheel with the control key.
 */
export function usePinch(element: RefObject<HTMLElement | null>, { begin, pinch, scrolls }: { begin: (at: Point) => void; pinch: (times: number, at: Point) => void; /** Whether a plain scroll there counts as a pinch. */ scrolls: (at: Point, larger: boolean) => boolean }) {
  const last = useRef({ turned: -Infinity, scale: 1 });

  const wheel = useEffectEvent((event: WheelEvent) => {
    const at = { x: event.clientX, y: event.clientY };
    if (!event.ctrlKey && !(event.deltaY && scrolls(at, event.deltaY < 0))) return;
    event.preventDefault();
    if (event.timeStamp - last.current.turned > APART) begin(at);
    last.current.turned = event.timeStamp;
    const by = event.deltaMode === event.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
    pinch(Math.exp(-Math.max(-20, Math.min(20, by)) / 100), at); // a mouse's wheel turns in far larger steps than a pinch
  });

  const gesture = useEffectEvent((event: Event) => {
    event.preventDefault();
    const { type, scale, clientX: x, clientY: y } = event as GestureEvent;
    if (type === "gesturestart") begin({ x, y });
    else pinch(scale / last.current.scale, { x, y });
    last.current.scale = type === "gesturestart" ? 1 : scale;
  });

  // By hand, because React's own wheel listener can't keep the page from zooming.
  useEffect(() => {
    const target = element.current!;
    const [onWheel, onGesture] = [(event: WheelEvent) => wheel(event), (event: Event) => gesture(event)];
    target.addEventListener("wheel", onWheel, { passive: false });
    target.addEventListener("gesturestart", onGesture);
    target.addEventListener("gesturechange", onGesture);
    return () => {
      target.removeEventListener("wheel", onWheel);
      target.removeEventListener("gesturestart", onGesture);
      target.removeEventListener("gesturechange", onGesture);
    };
  }, [element]);
}
