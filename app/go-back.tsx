"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import machine from "./machine/machine.module.css";
import output from "./machine/output.module.css";
import { cameByLink, useLiesOver } from "./over";

/** The pill on the machine's upper edge, where the finished screen has "New photo". Back to the page that led here, or home for somebody who came straight here or from the checkout. `gone` folds the key away, where another key is the way on. */
export function GoBack({ gone }: { gone?: boolean }) {
  const router = useRouter();
  const over = useLiesOver();
  const pressed = useRef(false); // a second press would go back twice
  const byLink = useRef<boolean>(undefined);
  useLayoutEffect(() => void (byLink.current ??= cameByLink()), []); // the first answer counts: the dev server asks again once the page is there
  const back = (event: MouseEvent) => {
    if (!(over || byLink.current) || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (pressed.current) return;
    pressed.current = true;
    router.back();
  };
  return (
    <Link href="/" onClick={back} className={`${machine.change} ${machine.new} ${output.new} ${machine.goBack}`} data-pill data-gone={gone || undefined} inert={gone}>
      <span className={machine.chevron} aria-hidden="true">
        ‹
      </span>
      <span>Back</span>
    </Link>
  );
}
