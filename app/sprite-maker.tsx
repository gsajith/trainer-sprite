"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import type { Begin } from "@/lib/attempts";
import type { Box } from "@/lib/jev";
import { forgetPhoto, keepPhoto, keptPhoto } from "@/lib/kept-photo";
import { COINS_ADDED, COINS_WAIT } from "@/lib/pack";
import type { Pair } from "@/lib/pairs";
import { shrink } from "@/lib/shrink";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply } from "@/lib/sprite-api";
import type { OwnSprite } from "@/lib/runs";
import type { Account } from "./account";
import { buyPack } from "./actions";
import type { Kept } from "./machine/box";
import { check } from "./photo-picker";
import { newAttempt, reportBack, reportStage } from "./report-stage";
import type { CreatureSource } from "@/lib/creatures";
import { type Checkout, SpriteScreen, type State } from "./sprite-screen";
import { useLooks } from "./use-looks";

/** Session storage: the run whose start the server hasn't answered yet, for a reload in that moment. */
const SENT = "sprite-run";

/** The longest that the server looks at a photo before its run is there, in milliseconds. */
const CHECK_TIME = 25_000;

const NONE: OwnSprite[] = [];

/** Session storage: the sealed answer of a photo's check, by the photo's hash, for when the same photo is sent again. */
const CHECKED = "photo-checked-";

/** Session storage: where the person in a photo is, by the photo's hash. The same photo's saved sprite comes without a new check. */
const PERSON = "photo-person-";

/** Session storage: the credits before a visit to the checkout, to tell afterwards how many came. */
export const BEFORE_BUYING = "credits-before";

/** Session storage: who opened the checkout from the pack keys, `buyer()`. Backing out leads that buyer to the keys again. */
const FROM_KEYS = "from-pack-keys";

/** Session storage: the attempt that left for the checkout from the pack keys (lib/attempts.ts). */
const LEFT = "attempt-left";
/** Session storage: the attempt that came back from paying, until its coins are there. Another checkout can be opened meanwhile. Empty when this tab doesn't know which that was. */
const PAID = "attempt-paid";

const buyer = (account?: Account) => (typeof account === "object" ? account.email : "guest");

const failed = (error: SpriteError, wait?: number): State => ({ step: "error", error, ...(wait && { wait }) });

/** `credits` are those this visitor can spend here, in their account or as a guest. */
type Props = { pairs: Pair[]; sprites?: OwnSprite[]; account?: Account; credits?: number; usesCredit: boolean; left?: number; forSale: boolean; groups?: boolean; creatures?: CreatureSource };

/** Photo in, sprite out. It always opens ready for a photo. What was made before, or is still being made, is in the box under the machine. */
export function SpriteMaker({ pairs, sprites = NONE, account, credits, usesCredit, left, forSale, groups, creatures }: Props) {
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [state, setState] = useState<State>({ step: "ready" });
  /** The visitor has seen the warning about the chosen photo and went on. */
  const [anyway, setAnyway] = useState(false);
  /** What the last drawing gave back when it failed, for as long as `refreshing`. Undefined when nothing came back or nobody knows what. */
  const [cameBack, setCameBack] = useState<"credit" | "free sprite">();
  /** The machine shows the pack keys, and what came of a press on one. */
  const [buying, setBuying] = useState(false);
  const [checkout, setCheckout] = useState<Checkout>({});
  /** The last press on a pack key, until the keys go away. It `leaves` once the browser is on its way to Stripe's page. */
  const press = useRef<{ leaves?: boolean }>(undefined);
  /** The attempt that the open pack keys started, until a press on one of them. */
  const fresh = useRef<Begin>(undefined);
  /** The attempt that paid for the chosen photo's sprite, until that is made or turned down. */
  const paidFor = useRef<string>(undefined);
  /** Where that press leads, with the photo that has to be there again afterwards and the credits at the press. */
  const [way, setWay] = useState<{ press: typeof press.current; attempt: string; address: string; photo: Blob | null; had: number }>();
  const [, startAsking] = useTransition();
  /** A payment isn't confirmed yet. Kept apart from `state`, so that a wrong photo doesn't end the wait. */
  const [awaiting, setAwaiting] = useState(false);
  /** A run from before a reload whose start had no answer yet. It isn't among the sprites while the server still looks at the photo. */
  const [sent, setSent] = useState<string | null>(null);
  /** What this page drew last. The machine shows it, so the box doesn't until the machine is free again. */
  const [mine, setMine] = useState<string>();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router]);
  const words = useRef<HTMLDivElement>(null);
  const mainKey = useRef<HTMLButtonElement>(null);
  const saveKey = useRef<HTMLAnchorElement>(null);
  const drawing = state.step === "drawing";
  const run = drawing ? state.run : undefined;
  const chosen = drawing && state.chosen;
  if (run && run !== mine) setMine(run);
  const paid = drawing && state.paid;
  const person = drawing ? state.person : undefined;
  // Until the page has been read again its props are from while the credit or free sprite that came back was gone. So the next one is of the same kind.
  // Unless a credit came back and the props know of a free sprite, which goes first: something is left then, and it isn't a credit.
  const returned = refreshing ? cameBack : undefined;
  const nextIsCredit = returned ? returned === "credit" && (usesCredit || left === 0) : usesCredit;

  // Coins can come while the keys are out: a payment that is confirmed late, or one made in another tab.
  if (buying && left) setBuying(false);

  /** Shows how a drawing went. A finished sprite's screen has no words to hold the keyboard's place, so it moves on to the first key there. */
  const settle = useCallback((next: State, coin?: typeof cameBack) => {
    const waiting = document.activeElement === words.current;
    flushSync(() => {
      setState(next);
      setCameBack(coin);
    });
    if (waiting) saveKey.current?.focus();
  }, []);

  useEffect(() => {
    if (photo) return () => void setTimeout(() => URL.revokeObjectURL(photo.url), 5000); // it is still on screen for a moment while it leaves
  }, [photo]);

  useEffect(() => {
    const run = sessionStorage.getItem(SENT);
    if (!run) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the storage, so it is read after the first render
    setSent(run);
    sessionStorage.removeItem(SENT);
  }, []);
  useLooks(sent !== null && !sprites.some(({ run }) => run === sent), refresh, CHECK_TIME);

  // The ones being made that this page doesn't draw itself.
  const others = sprites.filter((one) => !one.size && one.run !== mine).map((one) => one.run).join();
  useEffect(() => {
    if (!others) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      timer = setTimeout(async () => {
        const ends = await Promise.all(others.split(",").map((one) => look(one)));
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
  }, [others, refresh]);
  const busy = drawing || state.step === "done";
  const box = sprites.filter((one) => one.run !== mine || (!busy && one.size)).map((one): Kept => ({ ...one, sprite: one.size && `/api/sprite/${one.run}` }));

  const visitor = buyer(account);
  /** Not while a policy page lies over this one: the address is that page's then, and says nothing of a payment. */
  const uncovered = usePathname() === "/";
  /** Back from Stripe's page, with new credits, without them, or before the payment is confirmed. The photo is there again. */
  const comeBack = useEffectEvent(() => {
    const had = sessionStorage.getItem(BEFORE_BUYING);
    if (had === null || credits === undefined) return;
    const boughtBy = sessionStorage.getItem(FROM_KEYS);
    // A link home, such as a policy page's, drops the word about a payment that is still waited for. The keys would come out, and the buyer could pay twice.
    if (!location.search && sessionStorage.getItem(PAID) !== null && sessionStorage.getItem(LEFT) === null) history.replaceState(null, "", `/?${COINS_WAIT}`);
    const says = location.search.slice(1);
    const paid = says === COINS_ADDED || says === COINS_WAIT; // more coins alone can have come some other way
    const kept = keptPhoto(visitor);
    forgetPhoto();
    const gone = sessionStorage.getItem(LEFT);
    // "Wait" can still be about an earlier payment, and then this one was backed out of.
    if ((says === COINS_ADDED && gone) || (says === COINS_WAIT && sessionStorage.getItem(PAID) === null)) {
      sessionStorage.removeItem(LEFT);
      sessionStorage.setItem(PAID, gone ?? "");
    } else reportBack(LEFT);
    const paidAttempt = sessionStorage.getItem(PAID) || undefined;
    if (boughtBy !== null && boughtBy !== visitor) {
      // Somebody else is here now: signed in meanwhile, or at a shared computer. The photo and the wish for a sprite weren't theirs.
      forgetBuying();
      setPhoto(null);
      setBuying(false);
      setAwaiting(false);
      return clearSearch();
    }
    if (kept) {
      setPhoto({ file: kept, url: URL.createObjectURL(kept) });
      setState((now) => (now.step === "drawing" ? { ...now, chosen: false } : { step: "ready" })); // a drawing from another tab is of another photo
    }
    const added = credits - Number(had);
    if (added <= 0 && says === COINS_WAIT) {
      setAwaiting(true); // asked again when the page has been read again
      return setState((now) => (now.step === "drawing" ? now : { step: "ready" }));
    }
    setAwaiting(false);
    forgetBuying();
    clearSearch();
    if (added > 0) {
      if (paid) paidFor.current = paidAttempt;
      setState((now) => (now.step === "drawing" || now.step === "checking" ? now : { step: "ready", added, starts: boughtBy !== null && paid }));
    } else if (boughtBy !== null) {
      setState((now) => (now.step === "drawing" ? now : { step: "ready" }));
      setBuying(left === 0);
    }
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- as above
  useEffect(() => void (uncovered && comeBack()), [credits, visitor, uncovered]);

  // The credits come once the payment is confirmed, and then the page goes on by itself.
  useLooks(awaiting && (state.step === "ready" || state.step === "error"), refresh);

  // Back from Stripe, the browser can show this page as it was left, with the photo and the pack keys still there.
  const asLeft = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    press.current = undefined;
    reportBack(LEFT);
    forgetCheckout();
    setCheckout({});
    refresh(); // it may be paid after all, in another tab
  });
  useEffect(() => {
    const listen = (event: PageTransitionEvent) => asLeft(event);
    window.addEventListener("pageshow", listen);
    return () => window.removeEventListener("pageshow", listen);
  }, []);

  /** Nothing stays kept of a checkout that is off. A payment that is still waited for needs its notes. */
  function forgetCheckout() {
    forgetPhoto();
    if (!awaiting) forgetBuying();
  }

  // Back, or coins that came, put the keys away, and `pay` goes no further.
  useEffect(() => {
    if (!buying) press.current = undefined;
  }, [buying]);

  /** Takes the pack keys out, or puts them away. `by` is what was pressed for them. */
  function showKeys(open: boolean, by?: "make key" | "coin slot") {
    if (press.current?.leaves) {
      // The browser is on its way to Stripe's page. Only another page change stops that everywhere, `window.stop()` doesn't in Safari's engine. So the home page comes in again, with the photo and without the keys.
      if (!awaiting) sessionStorage.removeItem(FROM_KEYS);
      return location.replace(`/${location.search}`); // without a #, which would load nothing
    }
    if (open && by) {
      fresh.current = newAttempt(by, !!photo);
      reportStage({ stage: "start", ...fresh.current });
    }
    setCheckout({});
    setBuying(open);
  }

  /** Goes to Stripe's page for a pack. The photo is made ready before, so nobody pays for one that can't be sent, and it stays in this browser. */
  async function pay(pack: number) {
    if (credits === undefined) return;
    const mine: typeof press.current = (press.current = {});
    setCheckout({ opening: pack });
    // An attempt ends with its checkout, so the next press from the same keys starts another.
    const begin = fresh.current ?? newAttempt("again", !!photo);
    fresh.current = undefined;
    reportStage({ stage: "start", ...begin, pack });
    const small = photo && (await shrink(photo.file));
    if (press.current !== mine) return;
    if (typeof small === "string") {
      setCheckout({});
      setBuying(false);
      return setState(failed(small));
    }
    // A guest's answer brings a cookie, and with it this page again. As one transition `way` waits until all of that is here: Safari shows an error page when the browser leaves before.
    startAsking(async () => {
      const address = await buyPack("/", account === "guest", pack, begin).catch(() => null);
      if (press.current !== mine) return;
      if (address) return startAsking(() => setWay({ press: mine, attempt: begin.attempt, address, photo: small, had: credits }));
      setCheckout({ failed: true });
      refresh(); // shows a guest's page, in case the sign-in has ended
    });
  }

  const leave = useEffectEvent(async ({ press: mine, attempt, address, photo: small, had }: NonNullable<typeof way>) => {
    if (!mine || press.current !== mine) return;
    sessionStorage.setItem(BEFORE_BUYING, String(had));
    sessionStorage.setItem(FROM_KEYS, visitor);
    sessionStorage.setItem(LEFT, attempt);
    if (small) await keepPhoto(small, visitor); // last, because it can fill the storage
    if (press.current !== mine) return forgetCheckout();
    mine.leaves = true;
    location.assign(address);
  });
  useEffect(() => {
    if (way) leave(way);
  }, [way]);

  // The server draws whether or not the page is open, so the page only asks how it goes.
  useEffect(() => {
    if (!run) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    const again = () => {
      timer = setTimeout(async () => {
        const next = await look(run, ++looks);
        if (gone) return;
        if (!next) return again();
        const now = shown(next, chosen, false, person);
        // A run that ended without a sprite gave its credit or free sprite back. A refused start never took one.
        // For the credits, which come back after a failure. And for the box, also when Next.js shows this page again on Back from the sprite's.
        refresh();
        const gaveBack = "run" in next && next.state === "failed" && paid !== undefined;
        settle(now.step === "error" ? { ...now, creditBack: gaveBack && paid } : now, gaveBack ? (paid ? "credit" : "free sprite") : undefined);
      }, 2000);
    };
    again();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [run, chosen, paid, person, refresh, settle]);

  async function make(file: File) {
    const goesOn = anyway || state.step === "warned";
    flushSync(() => {
      setAnyway(goesOn);
      setState({ step: "checking" });
    });
    (mainKey.current ?? words.current)?.focus(); // the pressed button can go away while it draws, and the keyboard's place with it
    const next = await ask(file, nextIsCredit, goesOn, paidFor.current);
    if (next.step === "error" || ("chosen" in next && next.chosen)) paidFor.current = undefined; // a warning, or another photo's drawing that comes first, isn't the end yet
    // What came back is still there after a start that took nothing, unless the answer is that there was none to take.
    const gone = next.step === "drawing" || (next.step === "error" && (next.error === "free-used" || next.error === "too-many"));
    settle(next.step === "drawing" ? { ...next, paid: next.chosen ? nextIsCredit : undefined } : next, gone ? undefined : returned);
    refresh(); // the start can have used a credit
  }

  return (
    <SpriteScreen
      pairs={pairs}
      account={account}
      sprites={box}
      state={awaiting && state.step === "ready" ? { step: "unconfirmed" } : state}
      photo={photo?.url}
      usesCredit={nextIsCredit}
      left={left}
      cameBack={!!returned}
      forSale={forSale}
      creatures={creatures}
      buying={buying}
      checkout={checkout}
      onBuying={showKeys}
      onPack={pay}
      groups={groups}
      words={words}
      mainKey={mainKey}
      saveKey={saveKey}
      onNew={() => {
        paidFor.current = undefined;
        flushSync(() => {
          setPhoto(null);
          setState({ step: "ready" });
        });
        mainKey.current?.focus();
      }}
      onPhoto={(file) => {
        const picked = check(file);
        paidFor.current = undefined; // that was for the photo before
        flushSync(() => {
          setAnyway(false);
          setPhoto("file" in picked ? { file, url: URL.createObjectURL(file) } : null);
          setState("file" in picked ? { step: "ready" } : failed(picked.error));
        });
        (mainKey.current ?? words.current)?.focus(); // the pressed button can go away, so on to the next thing to press, or to what went wrong
      }}
      onMake={() => photo && make(photo.file)}
    />
  );
}

/** Takes the return route's word out of the address, so that a reload doesn't hear it again. */
function clearSearch() {
  if ([COINS_ADDED, COINS_WAIT].includes(location.search.slice(1))) history.replaceState(null, "", "/");
}

function forgetBuying() {
  sessionStorage.removeItem(BEFORE_BUYING);
  sessionStorage.removeItem(FROM_KEYS);
  sessionStorage.removeItem(LEFT);
  sessionStorage.removeItem(PAID);
}

export function shown(reply: SpriteReply, chosen = true, saved = false, person?: Box): State {
  if ("run" in reply && reply.state === "failed" && !chosen) return { step: "ready", earlierFailed: true }; // nobody has looked at the chosen photo yet
  if ("error" in reply) return failed(reply.error, "wait" in reply ? reply.wait : undefined);
  if ("warning" in reply) return { step: "warned", warning: reply.warning };
  if (reply.state === "running") return { step: "drawing", run: reply.run, chosen, person };
  return { step: "done", run: reply.run, sprite: reply.sprite, scaled: reply.scaled, chosen, saved, person };
}

/** Sends the photo, which the server checks before it draws. `anyway` says that the visitor has seen the warning. `mayPay` says that the next coin was a credit when the button was pressed. Without it the server uses none, even if the free sprite has gone since the page loaded. `attempt` is the purchase that this sprite was waiting for (lib/attempts.ts). */
export async function ask(file: File, mayPay: boolean, anyway = false, attempt?: string): Promise<State> {
  const body = await shrink(file);
  if (typeof body === "string") return failed(body);
  if (body.size > MAX_PHOTO_BYTES) return failed("too-large");
  const digest = await crypto.subtle.digest("SHA-256", await body.arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const place = CHECKED + hash;
  const checked = sessionStorage.getItem(place);
  const run = crypto.randomUUID();
  sessionStorage.setItem(SENT, run);
  try {
    const response = await fetch("/api/sprite", { method: "POST", body, headers: { "x-run": run, ...(mayPay && { "x-credit": "1" }), ...(anyway && { "x-anyway": "1" }), ...(checked && { "x-checked": checked }), ...(attempt && { "x-attempt": attempt }) } });
    const reply = (await response.json()) as SpriteReply;
    sessionStorage.removeItem(SENT);
    if (reply.checked) sessionStorage.setItem(place, reply.checked);
    if (reply.person) sessionStorage.setItem(PERSON + hash, JSON.stringify(reply.person));
    if (!("run" in reply) || reply.run === run) return shown(reply, true, false, reply.person);
    // Another run: the saved sprite of this photo, or an earlier drawing that still runs.
    const saved = reply.state === "done";
    return shown(reply, saved, saved, saved ? whereIn(hash) : undefined);
  } catch {
    // The answer got lost, but the drawing may have started. Asking for the run tells.
    return { step: "drawing", run, chosen: true };
  }
}

function whereIn(hash: string): Box | undefined {
  const kept = sessionStorage.getItem(PERSON + hash);
  return kept ? (JSON.parse(kept) as Box) : undefined;
}

/** How the run ended. Undefined while it runs, and while there is no answer: the drawing goes on without one. */
async function look(run: string, looks = 12): Promise<SpriteReply | undefined> {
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
