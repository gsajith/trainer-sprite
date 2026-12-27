import Link from "next/link";

export default function NoSprite() {
  return (
    <main>
      <h1>No sprite here</h1>
      <p>It was deleted, or its 30 days are over.</p>
      <Link href="/">Make a sprite</Link>
    </main>
  );
}
