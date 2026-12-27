/**
 * Why the last sign-in failed, from the page's `error`: "link" for a link that no longer works, "failed" when this site
 * is to blame, or "google", and beside that one Better Auth puts its own code.
 */
export function signInProblem(error: string | string[] | undefined): string | null {
  if (!error) return null;
  if (error === "failed") return "That didn't work. Open the link again, or send yourself a new one.";
  if (![error].flat().includes("google")) return "That link was already used or has expired. Send yourself a new one.";
  if (error.includes("account_not_linked") || error.includes("address_not_checked"))
    return "Google hasn't confirmed that this address is yours. Use an email link instead.";
  return "Google sign-in didn't finish. Try again, or use an email link.";
}
