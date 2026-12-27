/**
 * Why the last sign-in failed, from the page's `error`. The page's own addresses name the way in, "link" or
 * "google". Better Auth puts its code in place of ours after a bad link, and beside it after a Google sign-in.
 */
export function signInProblem(error: string | string[] | undefined): string | null {
  if (!error) return null;
  if (![error].flat().includes("google")) return "That link was already used or has expired. Send yourself a new one.";
  if (error.includes("account_not_linked")) return "Google hasn't confirmed that this address is yours. Use an email link instead.";
  return "Google sign-in didn't finish. Try again, or use an email link.";
}
