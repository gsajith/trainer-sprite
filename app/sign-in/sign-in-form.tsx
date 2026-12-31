"use client";

import { type FormEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { authClient } from "@/lib/auth/client";
import { backFromGoogle, tellVisit } from "@/lib/visit";
import { GoBack } from "../go-back";
import { Cabinet } from "../machine/machine";
import machine from "../machine/machine.module.css";
import { Strip } from "../machine/strip";
import { Swap } from "../machine/swap";
import { useScreen } from "../use-screen";
import google from "./google.png";
import styles from "./sign-in.module.css";

export type Step = "start" | "typing" | "sending" | "sent";

type Props = {
  google: boolean;
  next: string;
  problem: string | null;
  /** The field is out at once, for somebody whose link didn't work. */
  typing?: boolean;
  /** For /screens. */
  sent?: string;
  /** Sends the link. /screens only makes as if. */
  send?: (email: string, next: string) => Promise<{ error: { status: number } | null }>;
};

const byEmail: NonNullable<Props["send"]> = (email, next) => authClient.signIn.magicLink({ email, callbackURL: next });

/** An emailed link or Google. The first sign-in makes the account. The red key stays the same button through all steps: it opens the field, sends the link, and leads back to the field. */
export function SignInForm({ google: hasGoogle, next, problem, typing, sent, send = byEmail }: Props) {
  const [email, setEmail] = useState(sent ?? "");
  const [sentTo, setSentTo] = useState(sent); // never what is still typed: a recording of the visit masks only a whole address (lib/posthog.ts)
  const [step, setStep] = useState<Step>(sent ? "sent" : typing ? "typing" : "start");
  const [asking, setAsking] = useState(false); // Google
  const [message, setMessage] = useState(problem);
  const isSent = step === "sent";
  const fieldOut = step === "typing" || step === "sending";
  const busy = step === "sending" || asking;
  useScreen(isSent ? "sign-in link sent" : fieldOut ? "sign-in email" : "sign-in");
  const deaf = useRef(0); // until this time a press is the second of a double press, which would send
  const words = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  /** Within the press itself, or an iPhone doesn't bring up its keyboard. */
  function openField() {
    flushSync(() => {
      setStep("typing");
      setMessage(null);
    });
    field.current?.focus({ preventScroll: true });
  }

  function press(event: MouseEvent) {
    if (fieldOut && !busy && event.timeStamp >= deaf.current) return; // the form sends
    event.preventDefault();
    if (busy) return;
    if (fieldOut) return field.current?.focus({ preventScroll: true }); // that press took the focus to the key
    deaf.current = event.timeStamp + 500;
    openField();
  }

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setStep("sending");
    setMessage(null);
    const { error } = await send(email, next).catch(() => ({ error: { status: 0 } }));
    if (error) {
      setStep("typing");
      setMessage(error.status === 429 ? "Too many tries. Wait a minute, then try again." : "That didn't work. Check the address and try again.");
      return;
    }
    tellVisit("sign-in asked", { by: "email" });
    flushSync(() => {
      setSentTo(email);
      setStep("sent");
    });
    words.current?.focus({ preventScroll: true }); // a screen reader reads what gets the focus
  }

  async function withGoogle() {
    if (busy) return;
    setAsking(true);
    setMessage(null);
    const { error } = await authClient.signIn
      .social({ provider: "google", callbackURL: backFromGoogle(next), errorCallbackURL: `/sign-in?error=google&next=${encodeURIComponent(next)}` })
      .catch(() => ({ error: true }));
    // Without an error the browser is on its way to Google. Going back shows this page as it was left, so it has to work then.
    setAsking(false);
    if (!error) return tellVisit("sign-in asked", { by: "google" });
    setMessage("Google sign-in didn't start. Try again, or use an email link.");
  }

  const says = { start: "Sign in with your email", typing: "Email me a link", sending: "Sending", sent: "Use a different email" }[step];
  return (
    <Cabinet
      head={<GoBack />}
      title={isSent ? "Link sent" : "Sign in"}
      screen={
        <div className={styles.panel} data-screen>
          <Strip id="sign-in-error" said={message} />
          <form onSubmit={sendLink}>
            <Fold open={fieldOut || isSent}>
              <Swap
                second={isSent}
                first={
                  <div className={styles.field}>
                    <label htmlFor="email">Email</label>
                    <input ref={field} id="email" type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(event) => {
                      deaf.current = 0;
                      setEmail(event.target.value);
                    }} aria-describedby="sign-in-error" />
                  </div>
                }
                next={
                  <div ref={words} tabIndex={-1} className={styles.words}>
                    Check <strong>{sentTo}</strong> for a link. It expires in 15 minutes.
                  </div>
                }
              />
            </Fold>
            <button className={`${machine.key} ${styles.main}`} data-light={isSent} aria-disabled={busy} onClick={press}>
              <Label light={isSent}>{says}</Label>
            </button>
            {hasGoogle ? (
              <button type="button" className={`${machine.key} ${machine.other} ${styles.google}`} aria-disabled={busy} onClick={withGoogle}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Google's own mark, from its download, as large as it is shown */}
                <img src={google.src} alt="" />
                Sign in with Google
              </button>
            ) : null}
          </form>
        </div>
      }
      keys={null}
    />
  );
}

/** Opens and shuts by its height, and all below it moves along. What is in it is uncovered by the key below. */
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={styles.fold} data-open={open} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

/** A key's words. New ones roll in as the old ones roll out, like the digits of the count. */
function Label({ light, children: says }: { light: boolean; children: string }) {
  const [now, setNow] = useState<{ says: string; light: boolean; old?: { says: string; light: boolean } }>({ says, light });
  if (now.says !== says) setNow({ says, light, old: { says: now.says, light: now.light } });
  return (
    <>
      {now.old ? (
        <span key={`${now.old.says} old`} className={styles.label} data-light={now.old.light} data-old aria-hidden="true">
          {now.old.says}
        </span>
      ) : null}
      <span key={now.says} className={styles.label} data-light={now.light} data-new={!!now.old}>
        {now.says}
      </span>
    </>
  );
}
