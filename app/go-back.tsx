"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useRef } from "react";
import machine from "./machine/machine.module.css";
import { Alone, useLiesOver } from "./over";

/** Back to the page that this one lies over, or home for somebody who came straight here. */
export function GoBack() {
  const router = useRouter();
  const over = useLiesOver();
  const pressed = useRef(false); // a second press would go back twice
  const back = (event: MouseEvent) => {
    if (!over || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (pressed.current) return;
    pressed.current = true;
    router.back();
  };
  return (
    <>
      <Link href="/" onClick={back} className={machine.goBack}>
        <span aria-hidden="true">←</span> Back
      </Link>
      {over ? null : <Alone />}
    </>
  );
}
