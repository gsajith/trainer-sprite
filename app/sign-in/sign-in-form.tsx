"use client";

import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth/client";
import styles from "./sign-in.module.css";

type State = { step: "ready" | "sending" | "asking Google" | "sent" } | { step: "error"; message: string };

/** An emailed link or Google. The first sign-in makes the account. */
export function SignInForm({ google, next, problem }: { google: boolean; next: string; problem: string | null }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>(problem ? { step: "error", message: problem } : { step: "ready" });
  const busy = state.step === "sending" || state.step === "asking Google";

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setState({ step: "sending" });
    const { error } = await authClient.signIn.magicLink({ email, callbackURL: next }).catch(() => ({ error: { status: 0 } }));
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
    <div className={styles.ways}>
      {/* Always there, so a screen reader hears when it fills. */}
      <div role="status">
        {state.step === "sent" ? (
          <p className={styles.sent}>
            Check <strong>{email}</strong> for a link. It works once and expires in 5 minutes. An address gets only a few a day, so if none
            arrives, try again tomorrow{google ? " or use Google" : null}.
          </p>
        ) : null}
      </div>
      {state.step === "sent" ? (
        <button type="button" className={styles.secondary} onClick={() => setState({ step: "ready" })}>
          Use another address
        </button>
      ) : (
        <>
          <form className={styles.form} onSubmit={sendLink}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-describedby="sign-in-error"
            />
            <button className={styles.primary} disabled={busy}>
              {state.step === "sending" ? "Sending" : "Email me a link"}
            </button>
          </form>
          {google ? (
            <button type="button" className={styles.google} disabled={busy} onClick={withGoogle}>
              <GoogleG />
              Continue with Google
            </button>
          ) : null}
        </>
      )}
      <p id="sign-in-error" role="alert" className={styles.error}>
        {state.step === "error" ? state.message : null}
      </p>
    </div>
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
