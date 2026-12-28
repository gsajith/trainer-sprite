import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { counts } from "./buy-pack-check.ts";

test("a purchase is run for payments, sign-in and cookies, not for docs, tests and styles", () => {
  for (const file of ["lib/credits.ts", "lib/guest.ts", "app/api/stripe/webhook/route.ts", "app/sign-in/link/page.tsx", "proxy.ts", "db/credits.sql", "package-lock.json", "scripts/buy-pack.ts", "scripts/public-lines.ts"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "docs/adr/0003.md", "lib/credits.test.ts", "app/sign-in/form.module.css", "app/lineup/lineup.tsx", "scripts/spike/generate.py"]) expect(counts(file), file).toBe(false);
});

// So a new file can't stay off the list in buy-pack-check.ts. lib/auth/expired only clears old sign-in rows.
test("every file that uses payments, sign-in or cookies counts", () => {
  const files = ["app", "lib"].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((name) => `${folder}/${name}`));
  const uses = files.filter((file) => /\.tsx?$/.test(file) && !file.includes(".test.") && /from "(stripe|better-auth[^"]*|[^"]*\/(credits|guest|auth|auth\/(?!expired)[^"]*))"|\bcookies(\(\)|\.[gs]et\()/.test(readFileSync(file, "utf8")));
  expect(uses.length).toBeGreaterThan(10);
  expect(uses.filter((file) => !counts(file))).toEqual([]);
});
