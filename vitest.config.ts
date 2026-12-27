import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ["{app,lib,scripts}/**/*.test.{ts,tsx}"] },
});
