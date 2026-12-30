"use client";

import { Fragment, type MouseEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { type Creature, type CreatureSource, listCreatures, pictureOf, search } from "@/lib/creatures";
import { lay, type Pixels } from "@/lib/sticker";
import { paint } from "./paint";
import { bounds, plain, readPixels } from "./picture";
import styles from "./buddy.module.css";

const ADD = "Add a pokemon";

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
      readPixels(url).then((pixels) => {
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
  onAdd: (creature: Creature) => void;
  onRemove: (buddy: Added) => void;
  onChoose: (buddy: Added) => void;
  /** For /screens: the list is open from the start, with this in its search box. */
  open?: string;
};

/** The editor's line for the buddies: one key with a picture of each, which opens the sheet that adds and removes them. */
export function Buddies(props: Props) {
  const { source, buddies, reads, open } = props;
  const [picking, setPicking] = useState(open !== undefined);
  return (
    <div className={styles.line}>
      <button type="button" className={styles.add} aria-haspopup="dialog" aria-label={buddies.length ? `${ADD}. Added: ${buddies.map(labelOf).join(", ")}` : ADD} onClick={() => setPicking(true)}>
        <span>+</span>
        {buddies.length ? (
          <span className={styles.stack}>
            {buddies.map((one) => (
              <Thumb key={one.key} read={reads.of(one)} />
            ))}
          </span>
        ) : source.icon ? (
          <span className={styles.icon}>
            {/* eslint-disable-next-line @next/next/no-img-element -- from the collection, and without it the words are enough */}
            <img src={source.icon} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
          </span>
        ) : null}
        <span>{ADD}</span>
      </button>
      {picking ? <Sheet {...props} onClose={() => setPicking(false)} /> : null}
    </div>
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

/** How many pictures may be missing before it counts as a collection that can't be reached. A few creatures have none. */
const MOST_MISSING = 12;

/** The added ones with a cross for each, and below them all of the collection. It stays open after a choice, for the next one. */
function Sheet({ source, buddies, reads, onAdd, onRemove, onChoose, open = "", onClose }: Props & { onClose: () => void }) {
  const [creatures, setCreatures] = useState<Creature[]>();
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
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
    listCreatures(source).then(
      (all) => gone || setCreatures(all),
      () => gone || setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [source, tries]);

  const close = () => dialog.current!.close(); // which gives the focus back
  const full = buddies.length >= MOST;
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
        {buddies.length ? (
          <ul className={styles.added} aria-label="Added">
            {buddies.map((one) => {
              const failed = reads.of(one) === "failed";
              return (
                <li key={one.key}>
                  <button
                    type="button"
                    className={styles.thumb}
                    aria-label={failed ? `${labelOf(one)} didn't load. Try again` : `Move ${labelOf(one)}`}
                    onClick={() => {
                      if (failed) return reads.again(one);
                      onChoose(one);
                      close();
                    }}
                  >
                    {failed ? "Try again" : <Thumb read={reads.of(one)} />}
                  </button>
                  <button
                    type="button"
                    className={styles.cross}
                    aria-label={`Remove ${labelOf(one)}`}
                    onClick={() => {
                      onRemove(one);
                      dialog.current!.focus(); // the key goes away
                    }}
                  >
                    <Cross />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className={styles.top}>
          {full ? <p>Six at most</p> : <input ref={box} type="search" placeholder="Search" aria-label="Search" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.key === "Enter" && box.current!.blur()} />}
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
          <div key={wanted} className={styles.list} data-rows={rows} inert={full} aria-busy={!found} onTouchMove={() => box.current?.blur()}>
            {found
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
