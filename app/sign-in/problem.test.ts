import { expect, test } from "vitest";
import { signInProblem } from "./problem";

test.each([
  [undefined, null],
  ["link", /link has expired/],
  ["failed", /didn't work/],
  ["google", /Google sign-in didn't finish/],
  [["google", "access_denied"], /Google sign-in didn't finish/],
  [["google", "account_not_linked"], /didn't work for this address/],
  [["google", "address_not_checked"], /didn't work for this address/],
])("%j", (error, message) => {
  if (message) expect(signInProblem(error)).toMatch(message);
  else expect(signInProblem(error)).toBeNull();
});
