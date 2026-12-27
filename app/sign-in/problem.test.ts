import { expect, test } from "vitest";
import { signInProblem } from "./problem";

test.each([
  [undefined, null],
  ["link", /link was already used/],
  ["failed", /didn't work/],
  ["google", /Google sign-in didn't finish/],
  [["google", "access_denied"], /Google sign-in didn't finish/],
  [["google", "account_not_linked"], /Google hasn't confirmed/],
  [["google", "address_not_checked"], /Google hasn't confirmed/],
])("%j", (error, message) => {
  if (message) expect(signInProblem(error)).toMatch(message);
  else expect(signInProblem(error)).toBeNull();
});
