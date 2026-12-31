"use client";

import { useEffect, useState } from "react";
import { CoinsView } from "../coins/coins-view";
import { isStill } from "../machine/reshape";

/** The page of packs as somebody comes back to it from paying for 100 coins: they arrive a moment after the page, or at once with reduced motion. */
export function PaidScreen() {
  const [paid, setPaid] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setPaid(true), isStill() ? 0 : 1200);
    return () => clearTimeout(timer);
  }, []);
  const coins = paid ? 107 : 7;
  return <CoinsView account={{ email: "ada@example.com", credits: coins, canBuy: true }} left={coins} checkout={{}} added={paid ? 100 : undefined} onPack={() => {}} />;
}
