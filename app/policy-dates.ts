type Version = { date: string; /** A hash of the page's words without the date. app/policy-dates.test.ts compares it and prints the new one. */ words: string };

/** When what a policy page says last changed, without and with group sprites (lib/groups.ts). New words need a new date and a new hash. */
export const UPDATED = {
  terms: {
    off: { date: "December 31, 2026", words: "944baa6110c9" },
    on: { date: "December 31, 2026", words: "438986105797" },
  },
  privacy: {
    off: { date: "December 31, 2026", words: "3063e7f7d2b5" },
    on: { date: "December 31, 2026", words: "8183555ab723" },
  },
} satisfies Record<string, Record<"off" | "on", Version>>;
