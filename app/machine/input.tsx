"use client";

import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sized } from "@/lib/sprite-size";
import { tellVisit } from "@/lib/visit";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { CHEST_GOES, type Coins, PaidKeys, OutOfCoins, PackKeys } from "./buy";
import { Chosen, Dashes } from "./chosen";
import { CoinDialog } from "./coin-dialog";
import { BACK, FLIPS_IN, useFlip } from "./flip";
import { EVERY, FOLD, fold } from "./fold";
import { startsAs } from "./hand-over";
import { Cabinet, type Sign } from "./machine";
import { type Said, Strip } from "./strip";
import styles from "./machine.module.css";
import { isMaking, isOpen, type Stage } from "./move";
import { isStill, reshape } from "./reshape";
import { Pill } from "./pill";
import { Slot } from "./slot";
import { Swap } from "./swap";

type Example = { name: string; width: number; height: number; low?: boolean };

/** The examples, by their folders in `public/examples`, where SOURCES.md says whose photos they are. The first three show, on a phone two. The row steps to the right from there: the last one in view leaves, and the last of this list comes in. The size is the sprite's, for the styles, because the page doesn't read the file. A `low` figure crouches, so its sprite is drawn smaller than the standing ones. The step from there to the next whole size was too large, so its file has a fifth more pixels each way. */
export const EXAMPLES: Example[] = [
  { name: "jersey", width: 80, height: 80 },
  { name: "couple", width: 80, height: 80 },
  { name: "crouch", width: 96, height: 96, low: true },
  { name: "coat", width: 80, height: 80 },
  { name: "bob", width: 80, height: 80 },
  { name: "sweater", width: 80, height: 80 },
  { name: "hat", width: 80, height: 80 },
  { name: "beige", width: 80, height: 80 },
];

type Props = {
  /** The pill of the page that this is on, instead of "Change" and "Back". */
  head?: ReactNode;
  /** Somebody else's drawing, which is only looked at: no keys and no slot. */
  watched?: boolean;
  sign?: Sign;
  stage?: Stage;
  /** The chosen photo's address in the browser. */
  photo?: string;
  /** The one before, which leaves its place after "New photo". */
  old?: string;
  /** How many sprites this visitor can still make. Unknown when the database didn't answer. */
  left?: number;
  /** One of them goes into the slot. */
  spending: boolean;
  /** It is used up. Until then the photo can still be turned down. */
  taken?: boolean;
  /** The pack keys are out, and the chest stands where the examples were. */
  buying: boolean;
  /** Takes them out and puts them away. Without it nothing is for sale. */
  onBuying?: (buying: boolean, by?: "coin slot") => void;
  /** The packs are in a dialog over the machine, because there are coins left. `onBuying` opens and closes that too. */
  dialog?: { open: boolean; /** What went wrong with the checkout. */ problem?: Said };
  onPack: (credits: number) => void;
  /** On the page of packs. */
  coins?: Coins;
  /** The pack whose checkout is opening. */
  opening?: number;
  /** The photo is looked at or drawn, so it can't be changed. */
  busy: boolean;
  /** What went wrong, or with `warns` what may. */
  problem?: Said;
  /** What the main key does. Without it the key is off. */
  main?: { label: string; /** Its words need smaller letters on a phone. */ long?: boolean; press?: () => void; costs?: boolean };
  mainKey?: RefObject<HTMLButtonElement | null>;
  onPick: () => void;
  /** Another box under the machine. */
  box?: ReactNode;
  children?: ReactNode;
};

/** The machine before the sprite: it takes a photo and a coin, and grows while the sprite is drawn. */
export function Input({ head, watched, sign, stage, photo: chosen, old, left, spending, taken, buying: buys, onBuying, dialog, onPack, coins: packs, opening, busy, problem, main, mainKey, onPick, box, children }: Props) {
  const { look } = useLook();
  const { grow, back } = look;
  // The page before had this machine too, so it starts as it stood there and changes from the first frame on. One that draws has something else on it.
  const [as, setAs] = useState(() => (stage ? undefined : startsAs()));
  useEffect(() => {
    if (!as) return;
    const next = requestAnimationFrame(() => setAs(undefined));
    return () => cancelAnimationFrame(next);
  }, [as]);
  const { buying, coins } = as ?? { buying: buys, coins: packs };
  const photo = as ? undefined : chosen; // the page of packs has none
  const [firstExample] = useState(as?.first ?? 0);
  const screen = useRef<HTMLDivElement>(null);
  const open = isOpen(stage);
  const making = isMaking(stage);
  const [first] = useState(open); // from the server on, and `reshape` changes it
  const backKey = useRef<HTMLElement>(null);
  const slotKey = useRef<HTMLButtonElement>(null);
  const fromSlot = useRef(false);
  useFlip(screen, buying);
  // The chest is still there while it goes.
  const [bought, setBought] = useState(buying);
  const [chestGoes, setChestGoes] = useState(false);
  if (buying !== bought) {
    setBought(buying);
    setChestGoes(!buying && !isStill());
  }
  // With a photo it stands beside that. It goes from where it stood.
  const [wide, setWide] = useState(!photo);
  if (buying && wide !== !photo) setWide(!photo);
  useEffect(() => {
    if (!chestGoes) return;
    const timer = setTimeout(() => setChestGoes(false), CHEST_GOES);
    return () => clearTimeout(timer);
  }, [chestGoes]);

  const keysMove = useRef<Animation>(undefined);
  useLayoutEffect(() => reshape(screen.current!, open, open ? grow : (grow * back) / 100), [open, grow, back]);
  // The keys have flipped away by now, and their room goes to the photo.
  useLayoutEffect(() => {
    const keys = screen.current!.parentElement!.querySelector<HTMLElement>(`.${styles.makes}`); // none for who only looks
    if (!keys || (!open && !keysMove.current)) return;
    keysMove.current?.cancel();
    const { height, marginTop } = getComputedStyle(keys);
    const ways = { height: [height, "0px"], marginTop: [marginTop, "0px"] };
    const how = { easing: "cubic-bezier(0.45, 0, 0.55, 1)", fill: "both" } as const;
    if (open) keysMove.current = keys.animate(ways, { ...how, duration: isStill() || first ? 0 : grow });
    else {
      const move = keys.animate(ways, { ...how, direction: "reverse", duration: isStill() ? 0 : (grow * back) / 100 });
      move.onfinish = () => move.cancel();
      keysMove.current = undefined;
    }
  }, [open, grow, back, first]);

  // The pressed key is gone, and the keyboard's place with it.
  const was = useRef(buying);
  useEffect(() => {
    if (was.current === buying) return;
    was.current = buying;
    (buying ? backKey : fromSlot.current ? slotKey : mainKey)?.current?.focus({ preventScroll: true });
    if (!buying) fromSlot.current = false;
  }, [buying, mainKey]);

  return (
    <>
      <Cabinet
        head={
          head ??
          (buys ? (
            <Pill ref={backKey} back onClick={() => onBuying?.(false)}>
              Back
            </Pill>
          ) : (
            <Pill ref={backKey} more="photo" gone={!chosen || busy || !!stage /* also while the machine closes after a failure */} onClick={onPick}>
              Change
            </Pill>
          ))
        }
        box={box}
        sign={sign}
        stage={stage}
        buying={buying}
        thanks={!!coins?.added}
        screen={
          <div ref={screen} data-screen className={`${styles.screen} ${styles.row}`} data-open={first} data-alone={!photo || undefined} data-buying={buying} data-coins={coins ? (coins.added ? "added" : "tells") : undefined} data-starts={as ? "" : undefined}>
            <PhotoFrame scan={stage === "waiting" ? "runs" : stage === "fall" || stage === "closing" ? "ends" : undefined} photo={photo} old={old} leaves={!stage} busy={busy || buying} away={buying && !photo} flips={chestGoes} onPick={onPick} />
            <Examples from={firstExample} holds={busy || buying || !!stage} />
            {buying || chestGoes ? <OutOfCoins wide={wide} leaves={!buying} coins={coins} /> : null}
            {stage === "waiting" || stage === "fall" || stage === "closing" ? <Wait comes={!first} closing={stage === "closing"} /> : null}
          </div>
        }
        keys={
          watched ? null : <>
            <Strip said={problem} />
            <Swap
              second={buying}
              next={
                coins ? (
                  <Swap second={!!coins.added} first={<PackKeys opening={opening} onPack={onPack} />} next={<PaidKeys added={coins.added ?? 0} left={left ?? 0} onPress={() => onBuying?.(false)} />} />
                ) : (
                  <PackKeys opening={opening} onPack={onPack} />
                )
              }
              first={
                <div className={`${styles.keys} ${styles.makes}`}>
                  <button ref={mainKey} type="button" className={styles.key} data-long={main?.long && !making} aria-disabled={making || !main?.press} onClick={(!making && main?.press) || (() => tellVisit("make pressed", { leads_to: "nothing" }))}>
                    {making ? "One moment..." : (main?.label ?? "Make my sprite")}
                    {main?.costs && !making ? <small>Costs 1 coin</small> : null}
                  </button>
                  <Slot
                    left={left}
                    spending={spending}
                    taken={taken}
                    onMore={
                      onBuying &&
                      (() => {
                        fromSlot.current = !left;
                        onBuying(true, "coin slot");
                      })
                    }
                    off={making || (busy && !!left)}
                    moreKey={slotKey}
                    look={look}
                  />
                </div>
              }
            />
          </>
        }
      >
        {children}
      </Cabinet>
      {dialog ? <CoinDialog {...dialog} opening={opening} onPack={onPack} onClose={() => onBuying?.(false)} onGone={() => slotKey.current?.focus({ preventScroll: true })} /> : null}
    </>
  );
}

/** How long it takes, under the photo, where the finished picture has its controls. The words come up from the lower edge once the machine has grown. They go down behind that once the sprite falls into it, or up as the machine closes after a failed drawing. */
function Wait({ comes, closing }: { comes: boolean; closing: boolean }) {
  const words = useRef<HTMLDivElement>(null);
  const place = useRef("");
  // The box is gone as it closes, so they stay where they were.
  useLayoutEffect(() => {
    const { offsetLeft: x, offsetTop: y, offsetWidth: wide, offsetHeight: high } = words.current!;
    if (closing) words.current!.style.cssText = place.current;
    else place.current = `position:absolute;grid-area:auto;box-sizing:border-box;left:${x}px;top:${y}px;width:${wide}px;height:${high}px`;
  }, [closing]);
  return (
    <div ref={words} className={styles.wait} data-comes={comes || undefined}>
      <span>
        Takes <span className={styles.whole}>20-30</span>{" "}
        <span className={styles.whole}>
          seconds
          <span className={styles.dots}>
            <i>.</i>
            <i>.</i>
            <i>.</i>
          </span>
        </span>
      </span>
    </div>
  );
}

/** A blank spot at the start of the row, for the visitor's photo. */
function PhotoFrame({ scan, photo, old, leaves, busy, away, flips, onPick }: { scan?: "runs" | "ends"; photo?: string; old?: string; leaves: boolean; busy: boolean; /** Flipped away. */ away: boolean; /** A photo comes in like the tiles beside it, once the chest has gone from there. */ flips: boolean; onPick: () => void }) {
  // The photo that was here last, which leaves when nothing takes its place.
  const [last, setLast] = useState(photo);
  if (photo && photo !== last) setLast(photo);
  const gone = last ?? old;
  const { tileFlip } = useLook().look;
  // The photo plays its way in only when it lands in a spot that stood empty on screen, never when the screen opens with it or the making starts.
  const [before, setBefore] = useState(photo);
  const [enters, setEnters] = useState<"grows" | "flips" | "over">();
  // The photo that another one grows over: the one before, or that of the last sprite, whose picture has just shrunk into the spot.
  const [under, setUnder] = useState<string>();
  const [stayed, setStayed] = useState(leaves);
  if (leaves !== stayed) setStayed(leaves);
  if (photo !== before) {
    const lies = before ?? (stayed ? undefined : gone);
    setBefore(photo);
    setUnder(photo && !isStill() ? lies : undefined);
    setEnters(photo ? (lies ? "over" : flips ? "flips" : "grows") : undefined);
  }
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (enters === "flips") frame.current?.animate(FLIPS_IN, { duration: tileFlip, delay: CHEST_GOES, easing: BACK, fill: "backwards" });
  }, [enters, tileFlip]);
  if (!photo)
    return (
      <button type="button" className={styles.frame} data-part data-flips inert={away || busy} onClick={onPick}>
        <span className={styles.under}>
          <Blank />
        </span>
        <Dashes />
        {gone ? <Chosen photo={gone} old leaves={leaves} sync /> : null}
      </button>
    );
  return (
    <div ref={frame} className={styles.frame} data-part data-enters={enters === "flips" ? undefined : enters} onAnimationEnd={() => setUnder(undefined)}>
      <span className={styles.under} aria-hidden="true">
        <Blank />
      </span>
      {under ? <Chosen key={under} photo={under} old leaves={false} sync /> : null}
      <Chosen key={photo} photo={photo} sync={enters === "flips"} scan={scan} />
    </div>
  );
}

/** What the spot shows without a photo. */
export const Blank = () => (
  <>
    <span className={styles.plus} aria-hidden="true">
      +
    </span>
    <span className={styles.word}>Add your photo</span>
  </>
);

const SHOWN = 3;

/** Three photos, or two on a phone, each with the sprite made from it, for the eye only. On its back each is a blank tile. Every few seconds the row steps to the right, unless it `holds` or isn't on screen. */
function Examples({ from, holds }: { /** The first one in the row. */ from: number; holds: boolean }) {
  const { look, colors } = useLook();
  const row = useRef<HTMLDivElement>(null);
  const moves = useRef<Animation[]>([]);
  const [{ first, folds }, setRow] = useState({ first: from, folds: false });

  useEffect(() => {
    if (holds) return void moves.current.forEach((move) => move.updatePlaybackRate(3)); // a step on its way ends before the tiles flip
    const timer = setInterval(() => {
      const shows = row.current!.querySelector<HTMLElement>("[data-part]")!.offsetWidth > 0; // the row itself has no box to measure
      if (isStill() || !shows || !row.current!.querySelector<HTMLImageElement>("[data-waits] img")?.complete) return;
      setRow((now) => ({ first: (now.first || EXAMPLES.length) - 1, folds: true }));
    }, EVERY);
    return () => clearInterval(timer);
  }, [holds]);

  // The tiles already stand where the step ends, and the one that left is still there.
  useLayoutEffect(() => {
    if (!folds) return;
    const tiles = [...row.current!.children].filter((tile): tile is HTMLElement => tile instanceof HTMLElement && tile.offsetWidth > 0);
    const { arrives, stays, leaves } = fold(tiles[0].offsetWidth, parseFloat(getComputedStyle(row.current!).columnGap));
    moves.current = tiles.map((tile, i) => tile.animate(i === 0 ? arrives : i === tiles.length - 1 ? leaves : stays, { duration: FOLD, fill: "forwards" })); // held at its end until the tile that left is gone
    moves.current[0].onfinish = () => setRow((now) => ({ ...now, folds: false }));
    return () => moves.current.forEach((move) => move.cancel());
  }, [folds]);

  // The next one waits unseen, so that its pictures are there in time.
  const tiles = Array.from({ length: SHOWN + 1 }, (_, i) => ({ ...EXAMPLES[(first + i) % EXAMPLES.length], i }));
  const next = { ...EXAMPLES[(first || EXAMPLES.length) - 1], i: -1 };
  return (
    <div ref={row} className={styles.examples} data-folds={folds} data-first={first} aria-hidden="true">
      {(folds ? tiles : [...tiles.slice(0, SHOWN), next]).map(({ name, low, i, ...size }) => (
        <div key={name} className={styles.frame} data-part={i < 0 ? undefined : ""} data-waits={i < 0 ? "" : undefined} data-example>
          <div className={styles.card} data-flips style={{ "--i": Math.max(i, 0) } as CSSProperties}>
            <div className={styles.front}>
              {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
              <img src={`/examples/${name}/photo.jpg`} alt="" className={styles.photo} />
              <span className={styles.sticker} data-low={low} style={sized(size)}>
                <Edge sprite={`/examples/${name}/sprite.png`} look={look} color={colors.lit} />
                {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is too small to optimize */}
                <img src={`/examples/${name}/sprite.png`} alt="" />
              </span>
            </div>
            <div className={styles.blank} />
          </div>
        </div>
      ))}
    </div>
  );
}
