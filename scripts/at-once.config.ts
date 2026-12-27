// For `npm run at-once`. `npm test` leaves these checks out: they need the dev database.
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ["scripts/at-once.check.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
});
