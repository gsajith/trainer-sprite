import { expect, test } from "vitest";
import { ownMessages, publicLines } from "./public-lines.ts";

const own = ownMessages();

test("a made-up secret in a server line never reaches the public text", () => {
  const secret = "Plum7 tree.lamp"; // of no shape that a filter knows
  const output = [
    secret,
    `server: ⨯ Error: ${secret}`,
    `server: Error [NeonDbError]: password ${secret} refused`,
    `server: code: '42703', ${secret}`,
    `server: code: '${secret}'`,
    `server: sign-in failed: ${secret}`,
    `server: ${secret} checkout didn't open: ${secret}`,
    `buy-pack: ${secret}`,
    `buy-pack: Stripe's page shows no ${secret}`,
    `buy-pack: TimeoutError: waiting for ${secret}`,
  ].join("\n");
  const text = publicLines(output, own);
  for (const word of secret.split(/[ .]/)) expect(text.join("\n")).not.toContain(word);
  expect(text).toEqual([
    "server: Error",
    "server: NeonDbError",
    "server: 42703",
    "server: sign-in failed: …",
    "server: checkout didn't open: …",
    "buy-pack: failed",
    "buy-pack: Stripe's page shows no …",
    "buy-pack: TimeoutError",
  ]);
});

test("our own messages keep their text and small numbers", () => {
  expect(publicLines("balance after: 10\nserver: ⨯ Error: account page: no answer from the database\nbuy-pack: the webhook answered 503 to the refund", own)).toEqual([
    "balance after: 10",
    "server: account page: no answer from the database",
    "buy-pack: the webhook answered 503 to the refund",
  ]);
});
