import Link from "next/link";

/** They open over the page (app/over.tsx), which keeps its photo and its place. */
export const Policies = () => (
  <nav aria-label="Policies">
    <Link href="/privacy" scroll={false}>
      Privacy
    </Link>
    <Link href="/terms" scroll={false}>
      Terms
    </Link>
  </nav>
);
