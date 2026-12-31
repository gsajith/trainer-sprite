# Analytics

What the server tells PostHog about the site's health (`lib/health.ts`). README says how PostHog is turned on, what a recording holds and how the stages of buying a pack get there.

Every event has the same `distinct_id`, `server`, so none belongs to a visitor and a count of unique users means nothing here. Its time is when PostHog got it, right after the reply or the drawing. Without the key nothing is sent.

| Event | Properties | Sent when |
| --- | --- | --- |
| `drawing made` | `paid`, `seconds`, `cost` | A drawing ended with a sprite |
| `drawing refused` | `by`, and for `drawing` also `paid`, `seconds`, `cost` | No sprite is made of this photo |
| `drawing failed` | `at`, and for `match`, `drawing` and `finish` also `paid`, `seconds`, `cost`. `never ended` has `paid` | Something broke, before a drawing or in it |
| `turned away` | `limit` | A limit stopped a visitor who asked for a sprite |
| `checkout not opened` | `reason` | A press on a pack led nowhere |
| `sign-in email not sent` | `reason` | Somebody asked for a link and gets none. The page doesn't tell them |

- `paid`: true when a credit paid for the drawing, false for a free sprite. It is missing when the database had already ended the run.
- `seconds`: from the press to the saved sprite, with the photo's check.
- `cost`: dollars, as the logs say it. The check's own cost isn't in it.

| Property | Value | Meaning |
| --- | --- | --- |
| `by` | `check` | The check refused the photo. The event never says why |
| | `drawing` | A model refused it after a drawing was started |
| | `not a photo`, `too large` | The file can't be used. The page stops most of these before they are sent |
| `at` | `settings` | A setting is missing, so nobody can draw |
| | `database` | The database didn't answer before the drawing started |
| | `check` | A service that checks the photo didn't answer |
| | `match`, `drawing`, `finish` | The step of the drawing that failed. A picture missing from the database counts as `drawing` |
| | `never ended` | The server stopped during the drawing, or the database never took its end. It is found at the next start or by the daily job, so it can come hours late |
| `limit` | `free sprite used` | The free sprite is used and there is no credit |
| | `daily cap` | Today's free sprites are used up |
| | `failed drawings` | Too many paid drawings failed in 24 hours |
| | `photo limit` | Too many photos sent or checked, by one visitor or by the whole site |
| `reason`, checkout | `settings`, `database`, `payment page` | What is missing or didn't answer. `payment page` also stands for a price that isn't the page's |
| | `no buyer` | The browser keeps no cookies, or the sign-in ended |
| | `limit` | The address asked too often |
| `reason`, email | `own limit` | One visitor or one address asked too often |
| | `site limit` | The day's emails for the whole site are used up |
| | `email service`, `database` | What refused or didn't answer |

A press counts each time, so one visitor who tries five times is five events. One server sends at most 60 a minute of one event with one value, so that nobody can use up the plan's events. Drawings that ran are outside that limit.

A failed checkout is counted twice under two names: `checkout failed` is the stage of an attempt, once per attempt and for the funnel, and `checkout not opened` is every time, with the reason.
