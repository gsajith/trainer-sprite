import { useEffect } from "react";
import { type Screen, tellVisit } from "@/lib/visit";

/** Tells what the visitor sees now, each time it changes. */
export function useScreen(screen: Screen): void {
  useEffect(() => tellVisit("screen seen", { screen }), [screen]);
}
