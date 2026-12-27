import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { favourites, rawPictures } from "@/lib/cleanup";
import { spriteFolder } from "@/lib/generator";
import styles from "./cleanup.module.css";
import { Tuner } from "./tuner";

export const metadata: Metadata = { title: "Cleanup" };

// On the local dev server only, with a sprite folder.
export default async function CleanupPage({ searchParams }: { searchParams: Promise<{ picture?: string }> }) {
  await connection();
  if (!spriteFolder()) notFound();
  const [{ picture }, pictures, saved] = await Promise.all([searchParams, rawPictures(), favourites()]);
  return (
    <main className={styles.page}>
      <h1>Cleanup</h1>
      <Tuner start={pictures} favourites={saved} asked={picture} />
    </main>
  );
}
