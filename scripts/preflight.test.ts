import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { checkDatabase, checkStripe, COULD_NOT_RUN, CouldNotRunError, exitCode, openTwice } from "./preflight.ts";

test("without an answer from the database or Stripe a run could not start, and the message holds no address or key", async () => {
  await expect(checkDatabase("postgresql://owner:secret@localhost:1/db")).rejects.toThrow(/^could not run: the database doesn't answer$/);
  await expect(checkDatabase(undefined)).rejects.toThrow(CouldNotRunError);
  await expect(checkStripe("sk_test_secret", { host: "localhost", port: 1, protocol: "http", maxNetworkRetries: 0 })).rejects.toThrow(/^could not run: Stripe doesn't answer, or refuses the key$/);
});

test("only a run that could not start has the exit code of its own", () => {
  expect(COULD_NOT_RUN).not.toBe(1);
  expect(exitCode(new CouldNotRunError("away"))).toBe(COULD_NOT_RUN);
  expect(exitCode(new Error("the coins don't add up"))).toBe(1);
});

test("at-once stops with that code before its checks when the database is away", () => {
  const dir = mkdtempSync(join(tmpdir(), "preflight-test-"));
  try {
    writeFileSync(join(dir, ".env.local"), "DATABASE_URL=postgresql://owner:secret@localhost:1/db\n");
    const { status, stderr } = spawnSync(process.execPath, [resolve(import.meta.dirname, "preflight.ts")], { cwd: dir, encoding: "utf8" });
    expect(stderr).toMatch(/^could not run: the database doesn't answer$/m);
    expect(status).toBe(COULD_NOT_RUN);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a page that doesn't open is opened once more, and then the run could not go on", async () => {
  const open = vi.fn<() => Promise<unknown>>().mockRejectedValueOnce(new Error("Timeout 30000ms exceeded")).mockResolvedValue(null);
  await openTwice(open);
  expect(open).toHaveBeenCalledTimes(2);
  open.mockReset().mockRejectedValue(new Error("Timeout 30000ms exceeded"));
  await expect(openTwice(open)).rejects.toThrow(CouldNotRunError);
  expect(open).toHaveBeenCalledTimes(2);
});
