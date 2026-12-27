import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Unlock } from "@/app/match/unlock";
import styles from "@/app/sprite-maker.module.css";
import { ACCESS_COOKIE, browserKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { findSprite, isRunId } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import { DeleteSprite } from "./delete-sprite";

// Said here too, because the rest of the site drops it at launch and these pages never do.
export const metadata: Metadata = { title: "Trainer sprite", robots: { index: false, follow: false } };

/** One finished sprite. Whoever has its address may see it, and the address can't be guessed. Until issue #11 opens the site, they also need the access code. */
export default async function SpritePage({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  const jar = await cookies();
  if (!hasAccess(jar.get(ACCESS_COOKIE)?.value)) {
    return (
      <main>
        <h1>Trainer sprite</h1>
        <Unlock />
      </main>
    );
  }
  const browser = jar.get(VISITOR_COOKIE)?.value;
  const found =
    isRunId(run) &&
    (await findSprite(run, browser && browserKey(browser)).catch(() => {
      throw new SafeError("sprite page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
    }));
  if (!found) notFound();
  return (
    <main>
      <h1>Trainer sprite</h1>
      <section className={styles.result} aria-label="Sprite">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
        <img src={found.sprite} alt="Trainer sprite" />
        <a href={found.sprite} download="trainer-sprite.png">
          Download sprite, 80 x 80
        </a>
        <a href={found.scaled} download="trainer-sprite-large.png">
          Download large copy, 1024 x 1024
        </a>
        <p>This page goes on {found.until}.</p>
        {found.mine ? <DeleteSprite run={run} /> : null}
      </section>
    </main>
  );
}
