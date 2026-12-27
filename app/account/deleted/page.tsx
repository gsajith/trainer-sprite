import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Your account is deleted" };

export default function AccountDeleted() {
  return (
    <main>
      <h1>Your account is deleted</h1>
      <Link href="/">Make a sprite</Link>
    </main>
  );
}
