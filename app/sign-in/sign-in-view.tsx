import type { ComponentProps } from "react";
import { GoBack } from "../go-back";
import { Cabinet, Machine } from "../machine/machine";
import { SignInForm } from "./sign-in-form";
import styles from "./sign-in.module.css";

type Props = {
  /** The page to go to after signing in. */
  back: string;
  /** Signing in works. */
  open: boolean;
} & Omit<ComponentProps<typeof SignInForm>, "next">;

export function SignInView({ back, open, ...form }: Props) {
  return (
    <Machine face="input" narrow>
      {open ? (
        <SignInForm next={back} {...form} />
      ) : (
        <Cabinet
          head={<GoBack />}
          title="Sign in"
          screen={
            <div className={styles.words} data-screen>
              Sign-in isn&apos;t available yet.
            </div>
          }
          keys={null}
        />
      )}
    </Machine>
  );
}
