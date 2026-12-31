import { Lineup } from "../lineup/lineup";
import type { ComponentProps } from "react";
import { SignInForm } from "./sign-in-form";

type Props = {
  /** The page to go to after signing in. */
  back: string;
  /** Signing in works. */
  open: boolean;
  google: boolean;
  problem: string | null;
  sent?: string;
  send?: ComponentProps<typeof SignInForm>["send"];
};

export function SignInView({ back, open, google, problem, sent, send }: Props) {
  return (
    // Room for the whole form with a message of two lines above it, so nothing moves when one comes.
    <Lineup title="Sign in" text={open ? null : "Sign-in isn't available yet."} box="20.5rem">
      {open ? <SignInForm google={google} next={back} problem={problem} sent={sent} send={send} /> : null}
    </Lineup>
  );
}
