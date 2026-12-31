"use client";

import { type CSSProperties, Fragment, type MouseEvent, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Creature, type CreatureSource, listCreatures, pictureOf, search } from "@/lib/creatures";
import { lay, type Pixels } from "@/lib/sticker";
import { paint } from "./paint";
import { bounds, plain, readCreature } from "./picture";
import { isStill } from "./reshape";
import styles from "./buddy.module.css";

const ADD = "Add a Pokémon";

/** How many a picture gets. */
export const MOST = 6;
/** A buddy on the picture. The same creature can be there twice, so each has a key of its own. */
export type Added = Creature & { key: number };

/** The pixels of these buddies, once they are there. */
export function useCreatures(source: CreatureSource | undefined, buddies: Added[]) {
  const [reads, setReads] = useState<Record<string, Pixels | "failed" | undefined>>({});
  const asked = useRef(new Set<string>());
  const wanted = source ? buddies.map((one) => pictureOf(source, one)).filter((url) => !reads[url]).join("\n") : "";
  useEffect(() => {
    for (const url of wanted.split("\n")) {
      if (!url || asked.current.has(url)) continue;
      asked.current.add(url);
      readCreature(url).then((pixels) => {
        asked.current.delete(url);
        setReads((old) => ({ ...old, [url]: pixels ?? "failed" }));
      });
    }
  }, [wanted]);
  return {
    of: (one: Added) => (source ? reads[pictureOf(source, one)] : undefined),
    again: (one: Added) => source && setReads((old) => ({ ...old, [pictureOf(source, one)]: undefined })),
  };
}

type Props = {
  source: CreatureSource;
  /** In the order they were added. */
  buddies: Added[];
  reads: ReturnType<typeof useCreatures>;
  /** The key of the one that was selected last. */
  front?: number;
  onAdd: (creature: Creature) => void;
  onRemove: (buddy: Added) => void;
  onChoose: (buddy: Added) => void;
  /** For /screens: the list is open from the start, with this in its search box. */
  open?: string;
};

/** The editor's line for the buddies: one key with a picture of each, which opens the sheet that adds and removes them. */
export function Buddies(props: Props) {
  const { source, buddies, reads, front, open } = props;
  const [picking, setPicking] = useState(open !== undefined);
  return (
    <div className={styles.line}>
      <button type="button" className={styles.add} aria-haspopup="dialog" aria-label={buddies.length ? `${ADD}. Added: ${buddies.map(labelOf).join(", ")}` : ADD} onClick={() => setPicking(true)}>
        <Face buddies={buddies} reads={reads} front={front} icon={source.icon} />
      </button>
      {picking ? <Sheet {...props} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}

/** How far from the middle the pictures are, and how large: the front one, its neighbors, and so on to the back. */
const SEATS = [
  { x: 0, size: 1.1 },
  { x: 16, size: 0.88 },
  { x: 28, size: 0.76 },
  { x: 38, size: 0.66 },
];
const WIDE = 30;

/** Where a picture is that comes so many places after the front one, in a ring of so many. */
function seat(after: number, count: number) {
  const place = ((after % count) + count) % count;
  const side = place > count / 2 ? place - count : place;
  const { x, size } = SEATS[Math.abs(side)];
  return { transform: `translateX(${Math.sign(side) * x}px) scale(${size})`, zIndex: -Math.abs(side) };
}

/** How long a picture takes into the ring or out of it, in milliseconds. */
const [INTO, OUT] = [260, 160];

/** What the key shows: the pictures as a ring seen from the front, with the selected one in the middle, or the icon while there are none, and the words.
 * Another one gets to the middle by the shortest way round, one place after the other. A new one comes down from the key's upper edge, one that is removed goes back up there, and everything else glides to its new place. */
function Face({ buddies, reads, front, icon }: Pick<Props, "buddies" | "reads" | "front"> & { icon?: string }) {
  const ring = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const count = buddies.length;
  const at = Math.max(0, buddies.findIndex(({ key }) => key === front));
  const [left, right] = [SEATS[Math.floor(Math.max(0, count - 1) / 2)], SEATS[Math.floor(count / 2)]];
  const [start, end] = count ? [left, right].map(({ x, size }) => x + (WIDE * size) / 2) : [6, 6]; // the icon has a wide clear part around it
  const all = count ? buddies.map(({ key }) => String(key)).join(" ") : "icon";
  const ready = count ? buddies.filter((one) => typeof reads.of(one) === "object").map(({ key }) => String(key)).join(" ") : "icon";

  const last = useRef<{ all: string; ready: string; at: number; middle: number; words: number; nodes: Map<string, HTMLElement> }>(undefined);
  useLayoutEffect(() => {
    const [box, old] = [ring.current, last.current];
    if (!box) return void (last.current = undefined);
    const key = box.parentElement!;
    // From the key's middle, so that another width of the window in between makes no difference.
    const from = (one: HTMLElement) => one.offsetLeft - key.clientWidth / 2;
    const names = all.split(" ");
    const nodes = new Map(names.map((name) => [name, box.querySelector<HTMLElement>(`[data-one="${name}"]`)!]));
    const now = (last.current = { all, ready, at, middle: from(box) + start, words: from(words.current!), nodes });
    if (!old || isStill()) return;

    if (old.all === all && old.at !== at) {
      const ahead = (((at - old.at) % count) + count) % count;
      const steps = ahead > count / 2 ? ahead - count : ahead;
      [...nodes.values()].forEach((one, i) =>
        one.animate(
          Array.from({ length: Math.abs(steps) + 1 }, (_, step) => seat(i - old.at - step * Math.sign(steps), count)),
          { id: "seat", duration: INTO, easing: "ease-out" },
        ),
      );
    }

    const up = `${-box.offsetHeight / 2 - 20}px`; // over the key's edge, for the largest picture too
    const aside = old.middle - now.middle;
    if (old.all !== all) {
      const glide = { duration: INTO, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
      // Each adds to one that still runs, so nothing jumps when two are added at once.
      words.current!.animate({ translate: [`${old.words - now.words}px`, "0px"] }, { ...glide, composite: "add" });
      const before = old.all.split(" ");
      names.forEach((name, i) => {
        const one = nodes.get(name)!;
        if (old.nodes.get(name) !== one) return;
        const turning = one.getAnimations().filter(({ id }) => id === "seat");
        const was = turning.length ? getComputedStyle(one).transform : seat(before.indexOf(name) - old.at, before.length).transform;
        turning.forEach((turn) => turn.cancel());
        one.animate({ transform: [was, seat(i - at, count).transform] }, { ...glide, id: "seat" });
        one.animate({ translate: [`${aside}px`, "0px"] }, { ...glide, composite: "add" });
      });
      old.nodes.forEach((one, name) => {
        if (names.includes(name)) return;
        // React is done with it. It stays for its way out.
        one.removeAttribute("data-one");
        box.append(one);
        one.animate({ translate: [`${aside}px 0px`, `${aside}px ${up}`] }, { duration: OUT, easing: "ease-in", fill: "forwards" }).onfinish = () => one.remove();
      });
    }

    // One whose picture has yet to load comes in once it is there.
    const there = old.ready.split(" ");
    for (const name of ready.split(" ")) {
      if (name && !there.includes(name)) nodes.get(name)!.animate({ translate: [`0px ${up}`, "0px 0px"] }, { duration: INTO, easing: "cubic-bezier(0.3, 1.4, 0.6, 1)" });
    }
  }, [all, ready, at, count, start]);

  return (
    <>
      {count || icon ? (
        <span ref={ring} className={styles.stack} style={{ width: start + end, "--middle": `${start}px` } as CSSProperties}>
          {count ? (
            buddies.map((one, i) => (
              <span key={one.key} data-one={one.key} style={seat(i - at, count)}>
                <Thumb read={reads.of(one)} />
              </span>
            ))
          ) : (
            <span key="icon" data-one="icon" className={styles.icon}>
              {/* eslint-disable-next-line @next/next/no-img-element -- from the collection, and without it the words are enough */}
              <img src={icon} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
            </span>
          )}
        </span>
      ) : null}
      <span ref={words}>+ {ADD}</span>
    </>
  );
}

const keyOf = ({ id, other }: Creature) => `${id}${other ? " other" : ""}`;
/** For a screen reader. The eye sees the color. */
const labelOf = ({ name, other }: Creature) => (other ? `${name}, other color` : name);

/** The whole creature without the clear part around it. Its pixels are enlarged first, so that they stay sharp as the browser makes the picture as small as the key. */
function Thumb({ read }: { read?: Pixels | "failed" }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!read || read === "failed") return;
    const { x, y, width, height } = bounds(read);
    const large = plain({ width: width * 4, height: height * 4 });
    lay(large, { pixels: read, x: -x * 4, y: -y * 4, times: 4 });
    paint(canvas.current!, large);
  }, [read]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

/** How long the sheet takes to slide away, in milliseconds. */
const DOWN = 220;

/** How long after the request the word that it failed comes at the soonest, in milliseconds. By then the sheet is up, or the word from the last try is gone. */
const SOONEST = 450;

/** How many creatures in a row may have no picture before it counts as a collection that can't be reached. A few have none. */
const MOST_MISSING = 12;

/** The added ones with a cross for each, and below them all of the collection. It stays open after a choice, for the next one. */
function Sheet({ source, buddies, reads, onAdd, onRemove, onChoose, open = "", onClose }: Props & { onClose: () => void }) {
  const [creatures, setCreatures] = useState<Creature[]>();
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [lost, setLost] = useState<ReadonlySet<string>>(new Set()); // the creatures without a picture since the last one that loaded
  const [words, setWords] = useState(open);
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [tries, setTries] = useState(0);
  const wanted = useDeferredValue(words);
  const found = useMemo(() => creatures && search(creatures, wanted).filter(({ id }) => !missing.has(id)), [creatures, wanted, missing]);

  useEffect(() => {
    dialog.current!.showModal();
    // On a phone the keyboard would cover half of the list before anybody asked for it.
    ((matchMedia("(pointer: fine)").matches && box.current) || dialog.current!).focus();
  }, []);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const asked = performance.now();
    listCreatures(source).then(
      (all) => gone || setCreatures(all),
      () => gone || (timer = setTimeout(() => setFailed(true), asked + SOONEST - performance.now())),
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [source, tries]);

  const [leaves, setLeaves] = useState(false);
  useEffect(() => {
    if (!leaves) return;
    const timer = setTimeout(() => dialog.current!.close(), DOWN * 2); // in case the end of the slide is never heard
    return () => clearTimeout(timer);
  }, [leaves]);
  /** Closing gives the focus back. */
  const close = () => (isStill() ? dialog.current!.close() : setLeaves(true));
  const full = buddies.length >= MOST;
  const broken = failed || lost.size > MOST_MISSING;
  function miss(one: Creature) {
    setMissing((old) => new Set(old).add(keyOf(one)));
    setLost((old) => new Set(old).add(one.id));
  }
  const picture = (one: Creature) => <Picture source={source} creature={one} onMissing={() => miss(one)} onLoaded={() => setLost((old) => (old.size ? new Set() : old))} />;
  const rows = !!source.others && !!wanted.trim(); // a search shows both colors of what it finds

  function again() {
    setFailed(false);
    setMissing(new Set());
    setLost(new Set());
    setTries(tries + 1);
    dialog.current!.focus(); // the key goes away
  }

  return (
    <dialog ref={dialog} tabIndex={-1} className={styles.picker} aria-label={ADD} data-leaves={leaves || undefined} style={{ "--down": `${DOWN}ms` } as CSSProperties} onClose={onClose} onCancel={(event) => (event.preventDefault(), close())} onAnimationEnd={({ target, pseudoElement }) => leaves && target === dialog.current && !pseudoElement && dialog.current.close()} onClick={(event: MouseEvent) => event.target === dialog.current && close()}>
      <div className={styles.sheet}>
        <AddedRow buddies={buddies} reads={reads} onRemove={onRemove} onChoose={(one) => (onChoose(one), close())} onGone={() => dialog.current!.focus()} />
        <div className={styles.top}>
          {full ? <p>Maximum {MOST} Pokémon</p> : <input ref={box} type="search" placeholder="Search" aria-label="Search" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.key === "Enter" && box.current!.blur()} />}
          <button type="button" className={styles.cross} aria-label="Close" onClick={close}>
            <Cross />
          </button>
        </div>
        <div className={styles.under}>
          <button type="button" className={styles.again} inert={!broken} onClick={again}>
            Didn&apos;t load. Try again
          </button>
          {/* A new search starts at the top of its own list. A finger on the list puts the phone's keyboard away. */}
          <div key={wanted} className={styles.list} data-rows={rows} inert={full} aria-busy={!found && !broken} onTouchMove={() => box.current?.blur()}>
            {found && !broken
              ? found.map((one) =>
                  rows ? (
                    <Fragment key={one.id}>
                      <div aria-hidden="true">
                        <span>{one.name}</span>
                      </div>
                      {[one, { ...one, other: true }].map((color) => (
                        <button key={keyOf(color)} type="button" aria-label={labelOf(color)} disabled={missing.has(keyOf(color))} onClick={() => onAdd(color)}>
                          {missing.has(keyOf(color)) ? null : picture(color)}
                        </button>
                      ))}
                    </Fragment>
                  ) : (
                    <button key={one.id} type="button" onClick={() => onAdd(one)}>
                      {picture(one)}
                      <span>{one.name}</span>
                    </button>
                  ),
                )
              : Array.from({ length: 12 }, (_, i) => <div key={i} />)}
          </div>
        </div>
        <div role="status" className={styles.none}>
          {found?.length === 0 && !broken ? "No match" : null}
        </div>
      </div>
    </dialog>
  );
}

/** How long one takes to come into the row or leave it, in milliseconds. */
const MOVE = 240;

/** The added ones with a cross for each, over a slot for every one that a picture can have. A new one comes down from the sheet's upper edge into its slot. One that is removed goes back up, and those after it close the gap. */
function AddedRow({ buddies, reads, onRemove, onChoose, onGone }: Pick<Props, "buddies" | "reads" | "onRemove" | "onChoose"> & { /** The pressed key goes away. */ onGone: () => void }) {
  const [row, setRow] = useState(() => buddies.map((one) => ({ one, comes: false, leaves: false })));
  const isIn = (all: Added[], { key }: Added) => all.some((one) => one.key === key);
  const comes = buddies.filter((one) => !isIn(row.map(({ one }) => one), one));
  if (comes.length || row.some(({ one, leaves }) => !leaves && !isIn(buddies, one))) {
    const stays = isStill() ? row.filter(({ one }) => isIn(buddies, one)) : row.map((old) => ({ ...old, leaves: !isIn(buddies, old.one) }));
    setRow([...stays, ...comes.map((one) => ({ one, comes: true, leaves: false }))]);
  }
  useEffect(() => {
    if (!row.some(({ leaves }) => leaves)) return;
    const timer = setTimeout(() => setRow((old) => old.filter(({ leaves }) => !leaves)), MOVE);
    return () => clearTimeout(timer);
  }, [row]);
  return (
    <div className={styles.slots} style={{ "--move": `${MOVE}ms` } as CSSProperties}>
      <div aria-hidden="true">
        {Array.from({ length: MOST }, (_, i) => (
          <span key={i}>
            <Ball />
          </span>
        ))}
      </div>
      <ul className={styles.added} aria-label="Added">
        {row.map(({ one, comes, leaves }) => {
          const failed = reads.of(one) === "failed";
          return (
            <li key={one.key} data-comes={comes || undefined} data-leaves={leaves || undefined} inert={leaves}>
              <button type="button" className={styles.thumb} aria-label={failed ? `${labelOf(one)} didn't load. Try again` : `Select ${labelOf(one)}`} onClick={() => (failed ? reads.again(one) : onChoose(one))}>
                {failed ? "Try again" : <Thumb read={reads.of(one)} />}
              </button>
              <button type="button" className={styles.cross} aria-label={`Remove ${labelOf(one)}`} onClick={() => (onRemove(one), onGone())}>
                <Cross />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Picture({ source, creature, onMissing, onLoaded }: { source: CreatureSource; creature: Creature; onMissing: () => void; onLoaded: () => void }) {
  // eslint-disable-next-line @next/next/no-img-element -- the visitor's browser gets it from the collection, not through our server
  return <img src={pictureOf(source, creature)} alt="" width={96} height={96} loading="lazy" decoding="async" draggable={false} crossOrigin="anonymous" referrerPolicy="no-referrer" onError={onMissing} onLoad={onLoaded} />;
}

/** One line for each of its rows of pixels. */
const BALL = ["....#####....", "..##.....##..", ".#.........#.", ".#.........#.", "#...........#", "#....###....#", "######.######", "#....###....#", "#...........#", ".#.........#.", ".#.........#.", "..##.....##..", "....#####...."];
const Ball = () => (
  <svg viewBox="0 0 13 13" width={26} height={26} shapeRendering="crispEdges" fill="currentColor">
    <path d={BALL.flatMap((row, y) => [...row.matchAll(/#+/g)].map(({ index, 0: { length } }) => `M${index} ${y}h${length}v1h-${length}z`)).join("")} />
  </svg>
);

const Cross = () => (
  <svg viewBox="0 0 7 7" shapeRendering="crispEdges" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M0 .5h2M5 .5h2M0 1.5h3M4 1.5h3M1 2.5h5M2 3.5h3M1 4.5h5M0 5.5h3M4 5.5h3M0 6.5h2M5 6.5h2" />
  </svg>
);
