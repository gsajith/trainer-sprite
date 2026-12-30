import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import type { Reporter } from "vitest/node";

/** Seconds for one test file. The whole run takes 45 on GitHub, so only a file that got much slower needs more. */
const FILE_LIMIT = 60;
/** From here on a file is on its way to the limit, and our machines say so. */
const FILE_WARNING = 25;

/** Names the files that take long, even with every test in them green. Over the limit fails the run on GitHub. A busy machine of ours says little about the file, so there it is only a warning. */
const slowFiles: Reporter = {
  onTestRunEnd(files) {
    for (const file of files) {
      const { collectDuration, duration } = file.diagnostic();
      const seconds = Math.round((collectDuration + duration) / 1000);
      const name = path.relative(process.cwd(), file.moduleId);
      if (!process.env.CI) {
        if (seconds > FILE_WARNING) console.warn(`Slow file: ${name} took ${seconds}s. GitHub fails a file over ${FILE_LIMIT}s (vitest.config.ts)`);
      } else if (seconds > FILE_LIMIT) {
        console.error(`SLOW FILE: ${name} took ${seconds}s, and the limit is ${FILE_LIMIT}s (vitest.config.ts)`);
        process.exitCode = 1;
      }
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
    reporters: [...configDefaults.reporters, slowFiles],
  },
});
