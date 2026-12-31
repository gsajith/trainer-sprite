"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import machine from "./machine/machine.module.css";
import { Alone, cameByLink, useLiesOver } from "./over";

/** Back to the page that led here, or home for somebody who came straight here or from the checkout. `gone` folds the key away, on a page that turns into the next one by itself. */
export function GoBack({ gone }: { gone?: boolean }) {
  const router = useRouter();
  const over = useLiesOver();
  const pressed = useRef(false); // a second press would go back twice
  const byLink = useRef(false);
  useLayoutEffect(() => void (byLink.current = cameByLink()), []);
  const back = (event: MouseEvent) => {
    if (!(over || byLink.current) || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (pressed.current) return;
    pressed.current = true;
    router.back();
  };
  return (
    <>
      <Link href="/" onClick={back} className={machine.goBack} data-gone={gone || undefined} inert={gone}>
        <span aria-hidden="true">←</span> Back
      </Link>
      {over || gone ? null : <Alone />}
    </>
  );
}
