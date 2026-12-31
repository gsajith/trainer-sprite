# Analytics

What PostHog gets besides recordings: visits from the page (`lib/posthog.ts`), the stages of buying a pack (`lib/posthog-stages.ts`) and the site's health from the server (`lib/health.ts`). README says how PostHog is turned on, what a recording holds and how the stages get there.

## Visits

A visit is one page load. Its ids are only in the page's memory, so a visitor who comes back, reloads, returns from the payment page or opens a sign-in link is a new visit. Returning visitors can't be counted. PostHog's cookieless mode could, with a hash made on its servers, but it has no session ids and so no recordings, and the relay passes on no address to make the hash from. We keep the recordings and count visits.

| Event | Sent when |
| --- | --- |
| `$pageview` | The page was loaded, or its address changed. A new sprite takes its own address, and a policy page over the home page has one too |
| `$pageleave` | The page was closed or left for another site. `$prev_pageview_duration` has the seconds on its last address |
| `sprite made` | A drawing ended with a sprite while its maker's page was open. A maker who left is missing here, and `drawing made` below has them |
| `sprite shared` | The device's share sheet took the picture. Saving on an iPhone or iPad goes through that sheet too. No other device has it here |

The page drops any other event, and any field that isn't listed here or in `FIELDS` in `lib/posthog.ts`. Each of these events has:

| Property | Value |
| --- | --- |
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | The link's labels, each only when it is lowercase letters, digits and hyphens, up to 40 characters. `utm_term` names the account that posted |
| `referring_site` | The registered name of the site that led here, such as `example.com`, without what stands before it and without the page. A site on shared hosting is named by its host alone, so `ada.github.io` is `github.io`: the hosts aren't treated as endings, because the name in front is often a person's. Missing for a visit from nowhere, an app that doesn't say, this site itself, a private network, or an ending that isn't in `lib/visit.ts`. A name that a private network made up with a public ending, such as `printer.cloud`, looks like any other site and is kept |
| `landing_path` | The page the visit began on, from the list in `lib/visit.ts`. Any other is `other`, and every sprite's page is `/sprite/***` |
| `country` | Two letters from the host's header. The page asks `app/relay` for it, which keeps and passes on no address. Missing when that takes over a second |
| `language` | The browser's, two letters |
| `in_app` | True inside another app's own browser. Some apps on an iPhone open the page in a view that can't be told from Safari, so the true number is higher |
| `$device_type`, `$browser`, `$os`, `$viewport_width`, `$viewport_height` | What the page is open on |
| `$current_url`, `$pathname` | The address now, without its query and without a sprite's id |

The labels, the site and the landing page are those the visit began with, so no event has to be joined to the first.

A visit that begins on a sprite's page counts as shared: `utm_source` is `share`, `utm_medium` is `product` and `utm_content` is `link`. A link with labels of its own keeps those. It isn't one when the sprite is the visitor's own, when the page is only loaded anew, or when they come from this site.

## Sales

The stages of buying a pack have the attempt's number as `distinct_id`. `start`, `pack`, `checkout opened`, `checkout failed`, `back paid` and `confirmed` also have the labels and `referring_site` of the visit that the attempt began in, and the first four its `landing_path` too. `confirmed` is the sale. Stripe keeps the labels and the site with the checkout until then, because its webhook can be the only one to hear of the payment. On the way back from Stripe the page is loaded anew, so a sprite made after paying is a visit of its own, without the first source. The stage `sprite made` of the same attempt leads to the first source.

Visits, sprites and sales by source, in the last 7 days:

```sql
select properties.utm_source as source, properties.utm_content as content,
  uniqIf(distinct_id, event = '$pageview') as visits, countIf(event = 'sprite made' and properties.landing_path is not null) as sprites, countIf(event = 'confirmed') as sales
from events where timestamp > now() - interval 7 day group by source, content order by visits desc
```

`landing_path` tells the page's `sprite made` from the stage of the same name, which has none.

The page that the visits with a sale began on. The attempt's number joins the sale to its start:

```sql
select started.properties.landing_path as landing, count() as sales
from events as sale join events as started on started.distinct_id = sale.distinct_id
where sale.event = 'confirmed' and started.event = 'start' and sale.timestamp > now() - interval 7 day
group by landing order by sales desc
```

## Health

Every event of this part has the same `distinct_id`, `server`, so none belongs to a visitor and a count of unique users means nothing here. Its time is when PostHog got it, right after the reply or the drawing. Without the key nothing is sent.

| Event | Properties | Sent when |
| --- | --- | --- |
| `drawing made` | `paid`, `seconds`, `cost` | A drawing ended with a sprite |
| `drawing refused` | `by`, and for `drawing` also `paid`, `seconds`, `cost` | No sprite is made of this photo |
| `drawing failed` | `at`, and for `match`, `drawing` and `finish` also `paid`, `seconds`, `cost`. `never ended` has `paid` | Something broke, before a drawing or in it |
| `turned away` | `limit` | A limit stopped a visitor whose photo was already sent to the server |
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
| | `database` | The database didn't answer before the drawing started. Rarely, a run's id was used before |
| | `check` | A service that checks the photo didn't answer, or the database didn't during the check |
| | `match`, `drawing`, `finish` | The step of the drawing that failed. A picture missing from the database counts as `drawing` |
| | `never ended` | The server stopped during the drawing, or the database never took its end. It is found at the next start or by the daily job, so it can come hours late |
| `limit` | `free sprite used` | The free sprite is used and there is no credit |
| | `daily cap` | Today's free sprites are used up |
| | `failed drawings` | Too many paid drawings failed in 24 hours |
| | `photo limit` | Too many photos sent or checked, by one visitor or by the whole site |
| `reason`, checkout | `settings`, `database`, `payment page` | What is missing or didn't answer. `payment page` also stands for a price that isn't the page's |
| | `no buyer` | The browser keeps no cookies, or the sign-in ended. Also a member's press while the database doesn't answer |
| | `limit` | The address asked too often |
| `reason`, email | `own limit` | One visitor or one address asked too often |
| | `site limit` | The day's emails for the whole site are used up |
| | `email service`, `database` | What refused or didn't answer |

`free sprite used` and `daily cap` are far lower than the number of visitors who meet these limits. While packs are for sale, the page of a visitor with nothing left opens the packs at the make key and asks the server for nothing. Those presses are the stage `start` with the detail `make key`. The event comes only from a page that was opened while something was left, or while no packs are for sale. A press that gets `free sprite used` there and then opens the packs has both, so don't add the two.

One visitor who tries five times can be five events. Read the counts as a trend, not as exact totals. Only drawings that ran are all counted. Of any other event with one value, 250 in 24 hours means "250 or more", and `never ended` counts paid and free apart. The 24 hours begin with the first event, not at midnight, so on a chart by day the 250 can be spread over two days.

A failed checkout is counted twice under two names: `checkout failed` is the stage of an attempt, once per attempt and for the funnel, and `checkout not opened` can come again at each press, with the reason.
