"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import type { Begin } from "@/lib/attempts";
import type { Box } from "@/lib/jev";
import { type Chosen, chosenPhoto, choosePhoto, forgetPacksPhoto, forgetPhoto, keepPhoto, keptPhoto, photoBack } from "@/lib/kept-photo";
import { COINS_ADDED } from "@/lib/pack";
import { shrink } from "@/lib/shrink";
import { tellChosen, tellVisit } from "@/lib/visit";
import { MAX_PHOTO_BYTES, type SpriteReply } from "@/lib/sprite-api";
import type { OwnSprite } from "@/lib/runs";
import type { Account } from "./account";
import { buyPack } from "./actions";
import { BEFORE_BUYING, endWait, forgetPaidAttempt, forgetVisit, FROM_KEYS, isOver, isUnconfirmed, LEFT, LEFT_PACKS, startWait, toldHome, waited, waitForPacks } from "./checkout-notes";
import { clearWord } from "./clear-word";
import { withPicture } from "./machine/box";
import { check } from "./photo-picker";
import { newAttempt, reportBack, reportStage } from "./report-stage";
import { beingMade, failed, shown, useEnd, useOthers } from "./run-end";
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

/** Where sprites have their pages. */
const SPRITES = "/sprite/";

const buyer = (account?: Account) => (typeof account === "object" ? account.email : "guest");

/** `credits` are those this visitor can spend here, in their account or as a guest. */
type Props = { sprites?: OwnSprite[]; account?: Account; credits?: number; left?: number; forSale: boolean; groups?: boolean; creatures?: CreatureSource };

/** The photo on the machine is chosen and not used. */
const isUnused = ({ step }: State) => step === "ready" || step === "warned" || step === "error";

/** Photo in, sprite out. It always opens ready for a photo. What was made before, or is still being made, is in the box under the machine. */
export function SpriteMaker({ sprites = NONE, account, credits, left, forSale, groups, creatures }: Props) {
  const [photo, setPhoto] = useState<(Chosen & { url: string }) | null>(() => {
    const waiting = chosenPhoto(buyer(account)); // from before its visitor went to another page of the site, such as the one for signing in
    return waiting ? { ...waiting, url: URL.createObjectURL(waiting.file) } : null;
  });
  const [state, setState] = useState<State>({ step: "ready" });
  /** The visitor has seen the warning about the chosen photo and went on. */
  const [anyway, setAnyway] = useState(false);
  /** The last drawing failed and gave its credit or free sprite back, for as long as `refreshing`. */
  const [cameBack, setCameBack] = useState(false);
  /** The packs are out: as the machine's keys, or with coins left in a dialog. And what came of a press on one. */
  const [packs, setPacks] = useState<"keys" | "dialog">();
  const [checkout, setCheckout] = useState<Checkout>({});
  /** The last press on a pack, until the packs go away. `by` is who pressed, whose photo goes along. It `leaves` once the browser is on its way to Stripe's page. */
  const press = useRef<{ by: string; leaves?: boolean }>(undefined);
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
  const [own, setOwn] = useState<string>();
  const visitor = buyer(account);
  // Somebody else is here now, such as a guest after a member has signed out. The photo wasn't theirs. A drawing or a sprite on the screen stays until it ends or is left.
  if (photo && photo.by !== visitor && isUnused(state)) {
    setPhoto(null);
    setState({ step: "ready" });
  }
  // Nor was the dialog.
  const [seen, setSeen] = useState(visitor);
  if (seen !== visitor) {
    setSeen(visitor);
    if (packs === "dialog") setPacks(undefined);
  }
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const path = usePathname();
  /** The run whose address this page has: that of a press here, once the server knows it. */
  const [named, setNamed] = useState<string>();
  /** The run whose address it stands at, also while a policy page lies over it, and one that failed there. */
  const placed = useRef<string>(undefined);
  const lost = useRef<string>(undefined);
  /** Not at a sprite's address, where it would bring that sprite's own page, or load everything anew from a policy page. The way home reads the page again (see `follow`). */
  const refresh = useCallback(() => {
    if (!placed.current && !location.pathname.startsWith(SPRITES)) startRefresh(() => router.refresh());
  }, [router]);
  const mainKey = useRef<HTMLButtonElement>(null);
  const saveKey = useRef<HTMLAnchorElement>(null);
  const drawing = state.step === "drawing";
  const run = drawing ? state.run : undefined;
  if (run && run !== own) setOwn(run);
  const mine = drawing && state.mine;
  const person = drawing ? state.person : undefined;
  // Until the page has been read again its props are from while that was gone.
  const returned = refreshing && cameBack;

  // Coins can come while the keys are out: a payment that is confirmed late, or one made in another tab.
  if (packs === "keys" && left) setPacks(undefined);
  // The free sprite went after the page was read, and there are no coins either. So the pack keys come out by themselves.
  const nothingLeft = state.step === "error" && state.error === "free-used" && forSale && credits === 0 && !left;

  /** Shows how a drawing went. */
  const settle = useCallback((next: State, back = false) => {
    setState(next);
    setCameBack(back);
  }, []);

  const kept = useRef(photo);
  useEffect(() => {
    kept.current = photo;
    if (!photo) return;
    return () => {
      kept.current = null;
      setTimeout(() => kept.current === photo || URL.revokeObjectURL(photo.url), 5000); // it is still on screen for a moment while it leaves
    };
  }, [photo]);
  /** For the other pages, one of which can lie over this one. A photo that is being checked can still be turned down. */
  const unused = photo && (isUnused(state) || state.step === "checking") ? photo : undefined;
  useEffect(() => choosePhoto(unused && { file: unused.file, by: unused.by }), [unused]);

  useEffect(() => {
    const error = toldHome();
    const run = sessionStorage.getItem(SENT);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the storage, so it is read after the first render
    if (error) setState(failed(error));
    setSent(run);
    sessionStorage.removeItem(SENT);
  }, []);
  useLooks(sent !== null && !sprites.some(({ run }) => run === sent), refresh, CHECK_TIME);

  // The ones being made that this page doesn't draw itself. At a sprite's address the box isn't there, and the page isn't read again.
  const others = beingMade(sprites.filter((one) => one.run !== own));
  useOthers(named ? "" : others, refresh);
  const busy = drawing || state.step === "done";
  const box = sprites.filter((one) => one.run !== own || (!busy && one.size)).map(withPicture);

  /** Not while a policy page lies over this one: the address is that page's then, and says nothing of a payment. */
  const uncovered = path === "/";
  /** Back from Stripe's page, with new credits, without them, or before the payment is confirmed. The photo is there again. Also on every other way here while a payment is waited for. */
  const comeBack = useEffectEvent(() => {
    const brought = photoBack(visitor);
    if (brought) setPhoto({ file: brought, url: URL.createObjectURL(brought), by: visitor });
    waitForPacks();
    if (credits === undefined) return;
    const had = sessionStorage.getItem(BEFORE_BUYING);
    if (had === null && !waited()) return setAwaiting(false); // it can have ended on another page of this tab
    const boughtBy = sessionStorage.getItem(FROM_KEYS);
    const says = location.search.slice(1);
    const unconfirmed = isUnconfirmed(LEFT);
    const kept = keptPhoto(visitor);
    forgetPhoto();
    const gone = sessionStorage.getItem(LEFT) ?? "";
    const paid = says === COINS_ADDED || unconfirmed; // more coins alone can have come some other way
    if (!paid) reportBack(LEFT);
    else if (had !== null && unconfirmed) startWait({ by: boughtBy ?? visitor, had: Number(had), attempt: gone });
    const wait = waited();
    forgetVisit();
    clearWord("/");
    if ([boughtBy ?? visitor, wait?.by ?? visitor].some((by) => by !== visitor)) {
      // Somebody else is here now: signed in meanwhile, or at a shared computer. The photo and the wish for a sprite weren't theirs.
      endWait();
      setPhoto(null);
      setPacks(undefined);
      return setAwaiting(false);
    }
    if (kept) {
      setPhoto({ file: kept, url: URL.createObjectURL(kept), by: visitor });
      setState({ step: "ready" }); // a drawing that runs is another tab's
    }
    const added = credits - Number(had ?? wait?.had);
    /** What the visitor looks at doesn't give way to coins, nor does a sprite that got done during the wait. */
    const stays = ({ step }: State) => step === "drawing" || step === "checking" || step === "warned" || (awaiting && step === "done");
    if (added <= 0 && wait && !isOver(wait)) {
      setAwaiting(true); // asked again when the page has been read again
      return setState((now) => (stays(now) ? now : { step: "ready" }));
    }
    setAwaiting(false);
    endWait();
    if (added > 0) {
      if (paid || wait) paidFor.current = (says === COINS_ADDED && gone) || wait?.attempt || undefined;
      setState((now) => (stays(now) ? now : { step: "ready", added }));
    } else if (boughtBy !== null) {
      setState((now) => (now.step === "drawing" ? now : { step: "ready" }));
      setPacks(left === 0 ? "keys" : undefined);
    }
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- as above
  useEffect(() => void (uncovered && comeBack()), [credits, visitor, uncovered]);

  // The credits come once the payment is confirmed.
  useLooks(awaiting && state.step !== "drawing" && state.step !== "checking", refresh);
  /** Its time is over, and the page was just read once more without the coins. A payment can also fail for good. */
  const giveUp = useEffectEvent(() => {
    const wait = waited();
    if (wait && !isOver(wait)) return;
    endWait();
    setAwaiting(false);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock and the storage are read here
  useEffect(() => void (awaiting && uncovered && !refreshing && giveUp()), [awaiting, uncovered, refreshing]);

  // Back from Stripe, the browser can show this page as it was left, with the photo and the pack keys still there.
  const asLeft = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    press.current = undefined;
    reportBack(LEFT);
    forgetCheckout();
    forgetPacksPhoto();
    setCheckout({});
    if (waited()?.by === visitor) {
      setAwaiting(true); // the page can be from before that payment
      setPacks(undefined);
    }
    refresh(); // it may be paid after all, in another tab
  });
  useEffect(() => {
    const listen = (event: PageTransitionEvent) => asLeft(event);
    window.addEventListener("pageshow", listen);
    return () => window.removeEventListener("pageshow", listen);
  }, []);

  /** Nothing stays kept of a checkout that is off. */
  function forgetCheckout() {
    forgetPhoto();
    forgetVisit();
  }

  // Back, coins that came while the keys were out, or closing the dialog put the packs away, and `pay` goes no further.
  useEffect(() => {
    if (!packs) press.current = undefined;
  }, [packs]);

  /** The next sprite isn't of the photo that was paid for, whether or not its coins are there yet. */
  function forgetPaidFor() {
    paidFor.current = undefined;
    forgetPaidAttempt();
  }

  /** Takes the packs out, or puts them away. `by` is what was pressed for them. */
  function showKeys(open: boolean, by?: "make key" | "coin slot") {
    if (press.current?.leaves) {
      // The browser is on its way to Stripe's page. Only another page change stops that everywhere, `window.stop()` doesn't in Safari's engine. So the home page comes in again, with the photo and without the keys.
      sessionStorage.removeItem(FROM_KEYS);
      return location.replace(`/${location.search}`); // without a #, which would load nothing
    }
    if (open && by) {
      fresh.current = newAttempt(by, !!photo);
      reportStage({ stage: "start", ...fresh.current });
    }
    setCheckout({});
    setPacks(!open ? undefined : left || returned ? "dialog" : "keys");
  }

  const goBuy = useEffectEvent(() => {
    setState({ step: "ready" });
    showKeys(true, "make key"); // the press that found nothing left
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it also reports the attempt, which a render can't do
    if (nothingLeft) goBuy();
  }, [nothingLeft]);

  /** Goes to Stripe's page for a pack. The photo is made ready before, so nobody pays for one that can't be sent, and it stays in this browser. */
  async function pay(pack: number) {
    if (credits === undefined) return;
    const mine: typeof press.current = (press.current = { by: visitor });
    setCheckout({ opening: pack });
    // An attempt ends with its checkout, so the next press from the same keys starts another.
    const begin = fresh.current ?? newAttempt("again", !!photo);
    fresh.current = undefined;
    reportStage({ stage: "start", ...begin, pack });
    const small = photo && (await shrink(photo.file));
    if (press.current !== mine) return;
    if (typeof small === "string") {
      setCheckout({});
      setPacks(undefined);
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
    if (mine.by !== visitor) return setCheckout({}); // somebody else is here now
    sessionStorage.setItem(BEFORE_BUYING, String(had));
    sessionStorage.setItem(FROM_KEYS, visitor);
    sessionStorage.setItem(LEFT, attempt);
    sessionStorage.removeItem(LEFT_PACKS); // of a checkout that nobody came back from
    if (small) await keepPhoto(small, visitor); // last, because it can fill the storage
    if (press.current !== mine) return forgetCheckout();
    if (sessionStorage.getItem(FROM_KEYS) !== visitor) {
      // The member has signed out meanwhile.
      forgetCheckout();
      return setCheckout({});
    }
    mine.leaves = true;
    location.assign(address);
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only after a wait, when the member has gone
    if (way) leave(way);
  }, [way]);

  useEnd(run, (end) => {
    if (sessionStorage.getItem(SENT) === run) sessionStorage.removeItem(SENT);
    const now = shown(end, false, person);
    if (mine && now.step === "done") tellVisit("sprite made");
    if ("run" in end && end.state === "done" && (mine || named)) setNamed(run);
    else {
      if (run === named) lost.current = run;
      setNamed(undefined);
      refresh(); // for the credits, which come back after a failure
    }
    // A run that ended without a sprite gave its credit or free sprite back. A refused start never took one.
    settle(now, !!mine && "run" in end && end.state === "failed");
  });

  /** From the finished sprite on to the next. It keeps its address, so the browser's Back leads to it. */
  function leaveSprite() {
    forgetPaidFor();
    if (named && location.pathname !== "/") history.pushState(null, "", "/");
    setNamed(undefined);
  }

  /** An empty spot. */
  function startOver() {
    leaveSprite();
    setPhoto(null);
    setState({ step: "ready" });
  }

  /**
   * Keeps the address and the machine together. Changing it here loads nothing, so the photo stays. A policy page's address is left alone, this page only lies under it.
   */
  const follow = useEffectEvent(() => {
    const here = location.pathname;
    if (here === "/" && !named) {
      if (!placed.current) return;
      placed.current = undefined;
      return refresh();
    }
    if (here === "/") {
      if (placed.current === named && state.step === "done") return startOver(); // a link home was pressed
      placed.current = named;
      return history.replaceState(null, "", SPRITES + named);
    }
    if (!here.startsWith(SPRITES)) return;
    // Also back at it by Forward, before the page that Back led to was there.
    placed.current = here === SPRITES + named ? named : undefined;
    if (placed.current) return;
    if (here === SPRITES + lost.current) {
      history.replaceState(null, "", "/");
      return refresh(); // for the credits
    }
    router.replace(here); // Back or Forward led to another sprite. Not a refresh: the router would keep that sprite's page as the home page's
  });
  useEffect(() => follow(), [path, named]);

  async function make(file: File) {
    const goesOn = anyway || state.step === "warned";
    flushSync(() => {
      setAnyway(goesOn);
      setState({ step: "checking" });
    });
    mainKey.current?.focus(); // the pressed button can go away while it draws, and the keyboard's place with it
    const next = await ask(file, goesOn, paidFor.current);
    const outcome = checkedAs(next, goesOn);
    if (outcome) tellVisit("photo checked", { outcome });
    if (next.step !== "warned") paidFor.current = undefined; // the visitor can still go on after a warning
    // The page's count still has that free sprite. The answer shows together with the new count, which says what comes next.
    if (next.step === "error" && next.error === "free-used")
      return startRefresh(() => {
        settle(next);
        return router.refresh();
      });
    // What came back is still there after a start that took nothing, unless the answer is that there was none to take.
    const gone = next.step === "drawing" || (next.step === "error" && next.error === "too-many");
    settle(next, !gone && returned);
    // Without an answer to the start it isn't sure that there is a run.
    if ("run" in next && next.run !== sessionStorage.getItem(SENT)) setNamed(next.run);
    else refresh();
  }

  return (
    <SpriteScreen
      account={account}
      sprites={box}
      state={nothingLeft ? { step: "ready" } : awaiting && state.step === "ready" ? { step: "unconfirmed" } : state}
      photo={photo?.url}
      left={left}
      cameBack={returned}
      forSale={forSale}
      creatures={creatures}
      buying={packs === "keys"}
      dialog={packs === "dialog"}
      checkout={checkout}
      onBuying={showKeys}
      onPack={pay}
      groups={groups}
      mainKey={mainKey}
      saveKey={saveKey}
      onLeave={leaveSprite} // at the press, because a link can be pressed before the sprite has gone, and this address would win over that one
      onNew={() => {
        flushSync(startOver);
        mainKey.current?.focus();
      }}
      onDropped={(file) => {
        if ("file" in check(file)) choosePhoto({ file, by: visitor }); // on the finished sprite, and not on the machine yet
      }}
      onPhoto={(file) => {
        const picked = check(file);
        if ("file" in picked) tellChosen();
        flushSync(() => {
          leaveSprite(); // a photo can be dropped on the finished sprite
          setAnyway(false);
          setPhoto("file" in picked ? { file, url: URL.createObjectURL(file), by: visitor } : null);
          setState("file" in picked ? { step: "ready" } : failed(picked.error));
        });
        mainKey.current?.focus(); // the pressed button can go away, so on to the next thing to press, or to what went wrong
      }}
      onMake={() => photo && make(photo.file)}
    />
  );
}

/** What the check said, for lib/visit.ts. Nothing when the answer to a start doesn't tell, or the visitor went on after a warning. */
function checkedAs(answer: State, goesOn: boolean) {
  if (answer.step === "warned") return "warned";
  if (answer.step === "error" && answer.error === "refused") return "refused";
  return answer.step === "drawing" && answer.mine && answer.run !== sessionStorage.getItem(SENT) && !goesOn ? "passed" : undefined;
}

/** Sends the photo, which the server checks before it draws. `anyway` says that the visitor has seen the warning. `attempt` is the purchase that this sprite was waiting for (lib/attempts.ts). */
export async function ask(file: File, anyway = false, attempt?: string): Promise<State> {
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
    const response = await fetch("/api/sprite", { method: "POST", body, headers: { "x-run": run, ...(anyway && { "x-anyway": "1" }), ...(checked && { "x-checked": checked }), ...(attempt && { "x-attempt": attempt }) } });
    const reply = (await response.json()) as SpriteReply;
    sessionStorage.removeItem(SENT);
    if (reply.checked) sessionStorage.setItem(place, reply.checked);
    if (reply.person) sessionStorage.setItem(PERSON + hash, JSON.stringify(reply.person));
    // Another run of this photo is its saved sprite, or its drawing that another tab started. This press paid for neither.
    if ("run" in reply && reply.run !== run) return shown(reply, reply.state === "done", whereIn(hash));
    const next = shown(reply, false, reply.person);
    return next.step === "drawing" ? { ...next, mine: true } : next;
  } catch {
    // The answer got lost, but the drawing may have started. Asking for the run tells.
    return { step: "drawing", run, mine: true, unsure: true };
  }
}

function whereIn(hash: string): Box | undefined {
  const kept = sessionStorage.getItem(PERSON + hash);
  return kept ? (JSON.parse(kept) as Box) : undefined;
}
