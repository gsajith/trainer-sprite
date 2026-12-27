import { headers } from "next/headers";
import { canSignIn, memberEmail } from "@/lib/auth/auth";
import { SignInLink, SignOut } from "./account";
import styles from "./site-header.module.css";

/** Who is signed in and a way out, or a way in. Empty while the server can't sign anybody in. */
export async function SiteHeader() {
  const request = await headers(); // read first, so no page is built ahead with the build's settings
  if (!canSignIn()) return null;
  const email = await memberEmail(request);
  return <header className={styles.header}>{email ? <SignOut email={email} /> : <SignInLink />}</header>;
}
