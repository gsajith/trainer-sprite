"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth/client";
import styles from "../lineup/lineup.module.css";
import { Strip } from "../machine/strip";
import { Swap } from "../machine/swap";

type State = { step: "ready" | "sending" | "asking Google" | "sent" } | { step: "error"; message: string };

type Props = { google: boolean; next: string; problem: string | null; /** For /screens. */ sent?: string; /** Sends the link. /screens only makes as if. */ send?: (email: string, next: string) => Promise<{ error: { status: number } | null }> };

const byEmail: NonNullable<Props["send"]> = (email, next) => authClient.signIn.magicLink({ email, callbackURL: next });

/** An emailed link or Google. The first sign-in makes the account. */
export function SignInForm({ google, next, problem, sent, send = byEmail }: Props) {
  const [email, setEmail] = useState(sent ?? "");
  const [state, setState] = useState<State>(sent ? { step: "sent" } : problem ? { step: "error", message: problem } : { step: "ready" });
  const isSent = state.step === "sent";
  const sending = state.step === "sending" || isSent; // the button keeps its word as it slides away
  const busy = sending || state.step === "asking Google";

  // The pressed button is gone, and the keyboard's place with it. A screen reader reads what gets the focus.
  const was = useRef(isSent);
  const [words, field] = [useRef<HTMLDivElement>(null), useRef<HTMLInputElement>(null)];
  useEffect(() => {
    if (was.current === isSent) return;
    was.current = isSent;
    (isSent ? words : field).current?.focus({ preventScroll: true });
  }, [isSent, words, field]);

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setState({ step: "sending" });
    const { error } = await send(email, next).catch(() => ({ error: { status: 0 } }));
    if (!error) setState({ step: "sent" });
    else if (error.status === 429) setState({ step: "error", message: "Too many tries. Wait a minute, then try again." });
    else setState({ step: "error", message: "That didn't work. Check the address and try again." });
  }

  async function withGoogle() {
    setState({ step: "asking Google" });
    const { error } = await authClient.signIn
      .social({ provider: "google", callbackURL: next, errorCallbackURL: `/sign-in?error=google&next=${encodeURIComponent(next)}` })
      .catch(() => ({ error: true }));
    // Without an error the browser is on its way to Google. Going back shows this page as it was left, so it has to work then.
    setState(error ? { step: "error", message: "Google sign-in didn't start. Try again, or use an email link." } : { step: "ready" });
  }

  return (
    <>
      <Strip id="sign-in-error" said={state.step === "error" ? state.message : null} />
      <Swap
        steady
        second={isSent}
        first={
          <div className={styles.side}>
            <form className={styles.form} onSubmit={sendLink}>
              <label htmlFor="email">Email</label>
              <input ref={field} id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} aria-describedby="sign-in-error" />
              <button className={styles.primary} disabled={busy}>
                {sending ? "Sending" : "Email me a link"}
              </button>
            </form>
            {google ? (
              <button type="button" className={styles.google} disabled={busy} onClick={withGoogle}>
                <GoogleG />
                Continue with Google
              </button>
            ) : null}
          </div>
        }
        next={
          <div className={styles.side}>
            <div ref={words} tabIndex={-1} className={styles.text}>
              Check <strong>{email}</strong> for a link. It expires in 15 minutes. If it doesn&apos;t work, retry{google ? " or sign in with Google" : null}.
            </div>
            <button type="button" className={styles.quiet} onClick={() => setState({ step: "ready" })}>
              Use another address
            </button>
          </div>
        }
      />
    </>
  );
}

/** Google's own mark, which its rules for the button ask for. */
function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
