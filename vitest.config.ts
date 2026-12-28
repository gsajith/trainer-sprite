import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import type { Reporter } from "vitest/node";

/** Seconds for one test file. The whole run takes 45 on GitHub, so only a file that got much slower needs more. */
const FILE_LIMIT = 60;

/** Fails the run when a file is over the limit, even with every test in it green. On GitHub only: a busy machine of ours says nothing about the file. */
const fileLimit: Reporter = {
  onTestRunEnd(files) {
    for (const file of files) {
      const { collectDuration, duration } = file.diagnostic();
      const seconds = Math.round((collectDuration + duration) / 1000);
      if (seconds <= FILE_LIMIT) continue;
      console.error(`SLOW FILE: ${path.relative(process.cwd(), file.moduleId)} took ${seconds}s, and the limit is ${FILE_LIMIT}s (vitest.config.ts)`);
      process.exitCode = 1;
    }
  },
};

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["{app,lib,scripts}/**/*.test.{ts,tsx}"],
    // The first test of a file often waits for its database to start, which took over the usual 5 seconds on a busy machine.
    // With a worker for nearly every core, several full runs on one machine still ran into longer limits.
    maxWorkers: 4,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: [...configDefaults.reporters, ...(process.env.CI ? [fileLimit] : [])],
  },
});
