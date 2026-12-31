import { redirect } from "next/navigation";
import { expect, test } from "vitest";
import { tried } from "./tried";

test("no answer from the server is said like any other failure", async () => {
  expect(await tried(Promise.reject(new TypeError("Failed to fetch")))).toBe("That didn't work. Try again.");
  expect(await tried(Promise.resolve("You have more coins than this page showed."))).toBe("You have more coins than this page showed.");
});

test("a redirect after a deletion still leads away", async () => {
  await expect(tried(new Promise(() => redirect("/account/deleted")))).rejects.toThrow("NEXT_REDIRECT");
});
