"use client";

import { Fragment, type MouseEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { type Creature, type CreatureSource, listCreatures, pictureOf, search } from "@/lib/creatures";
import { lay, type Pixels } from "@/lib/sticker";
import { paint } from "./paint";
import { bounds, plain, readPixels } from "./picture";
import styles from "./buddy.module.css";

const ADD = "Add a pokemon";

/** The buddy's pixels, once they are there. */
export function useCreature(source: CreatureSource | undefined, buddy: Creature | undefined) {
  const url = source && buddy && pictureOf(source, buddy);
  const [tries, setTries] = useState(0);
  const [read, setRead] = useState<{ url: string; tries: number; pixels?: Pixels }>();
  useEffect(() => {
    if (!url) return;
    let gone = false;
    readPixels(url).then((pixels) => gone || setRead({ url, tries, pixels }));
    return () => {
      gone = true;
    };
  }, [url, tries]);
  const now = read && read.url === url && read.tries === tries ? read : undefined;
  return { pixels: now?.pixels, failed: !!now && !now.pixels, again: () => setTries(tries + 1) };
}

type Props = {
  source: CreatureSource;
  buddy?: Creature;
  read: ReturnType<typeof useCreature>;
  onChoose: () => void;
  onBuddy: (buddy: Creature | undefined) => void;
  /** For /screens: the list is open from the start, with this in its search box. */
  open?: string;
};

/** The editor's line for the one buddy: the key that opens the list, and once there is a buddy, one that chooses it on the picture and one that takes it away. */
export function Buddy({ source, buddy, read, onChoose, onBuddy, open }: Props) {
  const [picking, setPicking] = useState(open !== undefined);
  const key = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.line}>
      {buddy && !read.failed ? (
        <button type="button" className={styles.thumb} aria-label="Move the buddy" onClick={onChoose}>
          {read.pixels ? <Thumb pixels={read.pixels} /> : null}
        </button>
      ) : null}
      {read.failed ? (
        <button type="button" className={styles.add} onClick={read.again}>
          Didn&apos;t load. Try again
        </button>
      ) : (
        <button ref={key} type="button" className={styles.add} aria-haspopup="dialog" aria-label={buddy ? labelOf(buddy) : ADD} onClick={() => setPicking(true)}>
          <span>{buddy?.name ?? `+ ${ADD}`}</span>
          {!buddy && source.icon ? (
            <span className={styles.icon}>
              {/* eslint-disable-next-line @next/next/no-img-element -- from the collection, and without it the words are enough */}
              <img src={source.icon} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
            </span>
          ) : null}
        </button>
      )}
      {buddy ? (
        <button
          type="button"
          className={styles.cross}
          aria-label="Remove"
          onClick={() => {
            onBuddy(undefined);
            key.current?.focus(); // this key goes away
          }}
        >
          <Cross />
        </button>
      ) : null}
      {picking ? <Picker source={source} buddy={buddy} start={open} onBuddy={onBuddy} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}

const keyOf = ({ id, other }: Creature) => `${id}${other ? " other" : ""}`;
/** For a screen reader. The eye sees the color. */
const labelOf = ({ name, other }: Creature) => (other ? `${name}, other color` : name);

/** The whole creature without the clear part around it. Its pixels are enlarged first, so that they stay sharp as the browser makes the picture as small as the key. */
function Thumb({ pixels }: { pixels: Pixels }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const { x, y, width, height } = bounds(pixels);
    const large = plain({ width: width * 4, height: height * 4 });
    lay(large, { pixels, x: -x * 4, y: -y * 4, times: 4 });
    paint(canvas.current!, large);
  }, [pixels]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

/** How many pictures may be missing before it counts as a collection that can't be reached. A few creatures have none. */
const MOST_MISSING = 12;

function Picker({ source, buddy, start = "", onBuddy, onClose }: { source: CreatureSource; buddy?: Creature; start?: string; onBuddy: Props["onBuddy"]; onClose: () => void }) {
  const [creatures, setCreatures] = useState<Creature[]>();
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [words, setWords] = useState(start);
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [tries, setTries] = useState(0);
  const wanted = useDeferredValue(words);
  const found = useMemo(() => creatures && search(creatures, wanted).filter(({ id }) => !missing.has(id)), [creatures, wanted, missing]);

  useEffect(() => {
    dialog.current!.showModal();
    // On a phone the keyboard would cover half of the list before anybody asked for it.
    (matchMedia("(pointer: fine)").matches ? box : dialog).current!.focus();
  }, []);

  useEffect(() => {
    let gone = false;
    listCreatures(source).then(
      (all) => gone || setCreatures(all),
      () => gone || setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [source, tries]);

  const close = () => dialog.current!.close(); // which gives the focus back
  const pick = (one: Creature) => ({
    "aria-pressed": one.id === buddy?.id && !!one.other === !!buddy.other,
    onClick: () => {
      onBuddy(one);
      close();
    },
  });
  const picture = (one: Creature) => <Picture source={source} creature={one} onMissing={() => setMissing((old) => new Set(old).add(keyOf(one)))} />;
  const rows = !!source.others && !!wanted.trim(); // a search shows both colors of what it finds

  function again() {
    setFailed(false);
    setMissing(new Set());
    setTries(tries + 1);
    dialog.current!.focus(); // the key goes away
  }

  return (
    <dialog ref={dialog} tabIndex={-1} className={styles.picker} aria-label={ADD} onClose={onClose} onClick={(event: MouseEvent) => event.target === dialog.current && close()}>
      <div className={styles.sheet}>
        <div className={styles.top}>
          <input ref={box} type="search" placeholder="Search" aria-label="Search" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.key === "Enter" && box.current!.blur()} />
          <button type="button" className={styles.cross} aria-label="Close" onClick={close}>
            <Cross />
          </button>
        </div>
        {failed || missing.size > MOST_MISSING ? (
          <button type="button" className={styles.again} onClick={again}>
            Didn&apos;t load. Try again
          </button>
        ) : (
          // A new search starts at the top of its own list. A finger on the list puts the phone's keyboard away.
          <div key={wanted} className={styles.list} data-rows={rows} aria-busy={!found} onTouchMove={() => box.current!.blur()}>
            {found
              ? found.map((one) =>
                  rows ? (
                    <Fragment key={one.id}>
                      <div aria-hidden="true">
                        <span>{one.name}</span>
                      </div>
                      {[one, { ...one, other: true }].map((color) => (
                        <button key={keyOf(color)} type="button" aria-label={labelOf(color)} disabled={missing.has(keyOf(color))} {...pick(color)}>
                          {missing.has(keyOf(color)) ? null : picture(color)}
                        </button>
                      ))}
                    </Fragment>
                  ) : (
                    <button key={one.id} type="button" {...pick(one)}>
                      {picture(one)}
                      <span>{one.name}</span>
                    </button>
                  ),
                )
              : Array.from({ length: 12 }, (_, i) => <div key={i} />)}
          </div>
        )}
        <div role="status" className={styles.none}>
          {found?.length === 0 && !failed ? "No match" : null}
        </div>
      </div>
    </dialog>
  );
}

function Picture({ source, creature, onMissing }: { source: CreatureSource; creature: Creature; onMissing?: () => void }) {
  // eslint-disable-next-line @next/next/no-img-element -- the visitor's browser gets it from the collection, not through our server
  return <img src={pictureOf(source, creature)} alt="" width={96} height={96} loading="lazy" decoding="async" draggable={false} crossOrigin="anonymous" referrerPolicy="no-referrer" onError={onMissing} />;
}

const Cross = () => (
  <svg viewBox="0 0 7 7" shapeRendering="crispEdges" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M0 .5h2M5 .5h2M0 1.5h3M4 1.5h3M1 2.5h5M2 3.5h3M1 4.5h5M0 5.5h3M4 5.5h3M0 6.5h2M5 6.5h2" />
  </svg>
);
