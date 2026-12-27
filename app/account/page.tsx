import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { member } from "@/lib/auth/auth";
import { creditBalance } from "@/lib/credits";
import { memberSprites } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import styles from "./account.module.css";
import { DeleteAccount } from "./delete-account";
import { counted } from "./warning";

export const metadata: Metadata = { title: "Your account" };

/** A member's credits, their sprites of the last 30 days and a way to delete the account. It needs no access code, so that nobody is kept from deleting theirs. */
export default async function AccountPage() {
  const who = await member(await headers());
  if (!who) redirect("/sign-in?next=/account");
  const [credits, sprites] = await Promise.all([creditBalance(who.id), memberSprites(who.id)]).catch(() => {
    throw new SafeError("account page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
  });
  return (
    <main>
      <h1>Your account</h1>
      <p>You have {counted(credits)}.</p>
      <h2>Your sprites</h2>
      {sprites.length ? (
        <ul className={styles.sprites}>
          {sprites.map(({ run, sprite, made }) => (
            <li key={run}>
              <Link href={`/sprite/${run}`} prefetch={false}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
                <img src={sprite} alt={`Sprite from ${made}`} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p>No sprites yet. The ones you make while signed in stay here for 30 days.</p>
          <Link href="/">Make a sprite</Link>
        </>
      )}
      <div className={styles.delete}>
        <DeleteAccount email={who.email} credits={credits} />
      </div>
    </main>
  );
}
