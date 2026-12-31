/**
 * The dev page's speed for everything that moves: styles' transitions and animations, scripted ones, timers and the clock that drawn motion reads.
 * Nothing is touched until the speed first leaves 100%, so the page behaves as the site does by default.
 */
let speed = 1;
let installed = false;
let from = { real: 0, ours: 0 };

export function setSpeed(next: number) {
  if (typeof window === "undefined" || next === speed) return;
  if (!installed) install();
  const now = realNow();
  from = { real: now, ours: from.ours + (now - from.real) * speed };
  speed = next;
}

let realNow: () => number = () => 0;

function install() {
  installed = true;
  realNow = performance.now.bind(performance);
  const now = realNow();
  from = { real: now, ours: now };
  performance.now = () => from.ours + (realNow() - from.real) * speed;

  const [timeout, interval] = [window.setTimeout.bind(window), window.setInterval.bind(window)];
  window.setTimeout = ((handler: TimerHandler, time?: number, ...rest: unknown[]) => timeout(handler, (time ?? 0) / speed, ...rest)) as typeof window.setTimeout;
  window.setInterval = ((handler: TimerHandler, time?: number, ...rest: unknown[]) => interval(handler, (time ?? 0) / speed, ...rest)) as typeof window.setInterval;

  // Every animation of the page runs at the speed, also those that start later.
  const keep = () => {
    for (const animation of document.getAnimations()) if (animation.playbackRate !== speed) animation.playbackRate = speed;
    requestAnimationFrame(keep);
  };
  keep();
}
