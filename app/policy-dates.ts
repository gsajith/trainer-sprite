type Version = { date: string; /** A hash of the page's words without the date. app/policy-dates.test.ts compares it and prints the new one. */ words: string };

/** When what a policy page says last changed, without and with group sprites (lib/groups.ts). New words need a new date and a new hash. */
export const UPDATED = {
  terms: {
    off: { date: "December 27, 2026", words: "c3fdf6766026" },
    on: { date: "December 29, 2026", words: "65fa6d7d8f39" },
  },
  privacy: {
    off: { date: "December 30, 2026", words: "033859dac5c4" },
    on: { date: "December 30, 2026", words: "d5b3ff4fe114" },
  },
} satisfies Record<string, Record<"off" | "on", Version>>;
