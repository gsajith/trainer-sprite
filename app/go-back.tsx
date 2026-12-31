"use client";

import { useRouter } from "next/navigation";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import { Pill } from "./machine/pill";
import { cameByLink, useLiesOver } from "./over";

/** Back to the page that led here, or home for somebody who came straight here or from the checkout. `gone` takes the key away, where another key is the way on. */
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
    <Pill back href="/" gone={gone} onClick={back}>
      Back
    </Pill>
  );
}
