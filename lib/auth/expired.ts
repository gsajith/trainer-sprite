import { run } from "@/lib/match-store";

/** Deletes the sessions, emailed links and unfinished Google sign-ins that are past their time. They no longer sign anybody in. */
export async function deleteExpiredSignIns(): Promise<void> {
  await run('delete from sessions where "expiresAt" < now()', []);
  await run('delete from verifications where "expiresAt" < now()', []);
}
