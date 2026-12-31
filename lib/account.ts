// Deleting a member's account, with everything the database has on them.
import { runTogether } from "./match-store";
import { emptyRunsOf } from "./runs";

/**
 * Deletes the member with their sessions, Google account and emailed links, and empties their runs and packs. The bare rows of
 * those stay, so that no run id and no payment works twice, and so does the count of the address's and the browser's free sprite. Sprites that a browser made
 * as a guest became the member's when they signed in there (claimSprites). Any others aren't theirs and stay, and so do packs that a browser still holds.
 */
export const eraseMember = ({ id, email }: { id: string; email: string }) =>
  runTogether([
    // Waits for the starts and payments that already look at this member, so the statements after it see them. Later ones wait for the end, and then find no member.
    ["select from members where id = $1 for update", [id]],
    emptyRunsOf(id),
    // Only the values of emailed links hold an address. The case keeps the others from being read as one.
    ["delete from verifications where case when starts_with(identifier, 'magic-link:') then lower(value::json ->> 'email') = lower($1) end", [email]],
    ["update credit_purchases set email = null where email = lower($1)", [email]], // on packs they bought as a guest and never claimed
    // Their packs stay as bare rows without a holder. A guest's payment names their browser, so reported again without its row it would give the credits anew.
    ["update sprite_runs set credit_from = null, credit_slot = null where credit_from in (select checkout_session from credit_purchases where member_id = $1)", [id]],
    ["update credit_purchases set member_id = null where member_id = $1", [id]],
    ["delete from members where id = $1", [id]], // the rest goes with it (db/auth.sql, db/credits.sql)
  ]);
