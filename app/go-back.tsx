"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import machine from "./machine/machine.module.css";

/** Back to the page whose link led here: in this tab, or in the tab that opened this one, which still has its photo and its drawing. Home for somebody who came straight here. */
export function GoBack() {
  const router = useRouter();
  const back = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    // Only this site's own pages count here, so nobody is sent back to a search page.
    if (window.navigation?.canGoBack) {
      event.preventDefault();
      router.back();
    } else if (window.opener && !window.opener.closed) {
      event.preventDefault();
      window.close();
      setTimeout(() => router.push("/"), 300); // for a browser that doesn't let a page close its tab
    }
  };
  return (
    <Link href="/" onClick={back} className={machine.back}>
      <span aria-hidden="true">←</span> Back
    </Link>
  );
}
