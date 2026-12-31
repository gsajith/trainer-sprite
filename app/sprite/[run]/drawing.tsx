"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Lineup } from "@/app/lineup/lineup";

/** A sprite's page while it is still being drawn. It asks again until there is a sprite, or none. */
export function Drawing() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);
  return <Lineup title="Drawing your sprite..." text="About half a minute" />;
}
