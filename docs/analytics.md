# Analytics

What PostHog gets besides recordings: visits, their steps, heatmaps, page errors and loading times from the page (`lib/posthog.ts`), the stages of buying a pack (`lib/posthog-stages.ts`) and the site's health from the server (`lib/health.ts`). README says how PostHog is turned on, what a recording holds and how the stages get there.

## Visits

A visit is one page load. Its ids are only in the page's memory, so a visitor who comes back, reloads, returns from the payment page or opens a sign-in link is a new visit. Returning visitors can't be counted. PostHog's cookieless mode could, with a hash made on its servers, but it has no session ids and so no recordings, and the relay passes on no address to make the hash from. We keep the recordings and count visits.

| Event | Sent when |
| --- | --- |
| `$pageview` | The page was loaded, or its address changed. A new sprite takes its own address, and a policy page over the home page has one too |
| `$pageleave` | The page was closed or left for another site. `$prev_pageview_duration` has the seconds on its last address |
| `sprite made` | A drawing ended with a sprite while its maker's page was open. A maker who left is missing here, and `drawing made` below has them |
| `sprite shared` | The device's share sheet took the picture. Saving on an iPhone or iPad goes through that sheet too. No other device has it here |
| `screen seen` | Another screen shows without a new address. `screen` names it, from the list below |
| `first press` | The first press on a key, a link, a field or the finished picture, or the first dropped file. `seconds` counts from the start of the page load |
| `photo chooser opened` | A key opened the device's photo chooser. Missing for a dropped photo |
| `photo chosen` | A photo that can be used was chosen or dropped. Any other file leads to the screen `problem` |
| `photo checked` | The check's `outcome`: `passed`, `warned` or `refused`, never why. `refused` also stands for a photo that the page itself found too small or too narrow to send. Missing when the start failed for another reason, when the photo's sprite was there already, and for a photo that the visitor sends after a warning |
| `make pressed` | Each press of the make key. `leads_to` is `drawing` when it asked for a drawing, also when the page or the check then turned the photo down, `packs` when there was no coin, and `nothing` while a photo is checked or drawn, or when no sprite can be made |
| `sprite edited` | The finished picture was changed. `edit` says what: `shape`, `scene`, `color`, `move`, `size`, `flip`, `outline`, `shadow`, `buddy` or `reset`. Each counts once for a finished sprite |
| `sprite saved` | A press downloaded the picture. `file` is `png` or `vector`. The page can't see whether the download worked |
| `share sheet opened` | A press on "Save as image" asked for the share sheet, on an iPhone or iPad. `sprite shared` follows once it took the picture. A press while it is still open counts again |
| `make another pressed` | "New photo" on the finished screen |
| `sign-in asked` | The emailed link was sent, or the browser is on its way to Google. `by` is `email` or `google` |
| `sign-in finished` | A page shows a member after that, with the same `by`. Whoever was signed in already and uses a link isn't counted |

No key copies a link, so no event has that.

Three more events come from PostHog's own library. `lib/posthog.ts` makes each anew from the fields below.

| Event | Sent when |
| --- | --- |
| `$$heatmap` | Somebody clicked on `/`, `/coins` or `/sign-in`. See Heatmaps |
| `$exception` | An error or a refused promise that no code caught, also from while the page started, up to 10 of those. See Page errors |
| `$web_vitals` | The loading times are known, or the page was left. `$web_vitals_LCP_value` and `$web_vitals_FCP_value` are milliseconds until the largest and the first part showed, `$web_vitals_INP_value` until the page answered a press, and `$web_vitals_CLS_value` is how much it jumped. Not which part of the page it was |

| `screen` | What the visitor sees |
| --- | --- |
| `start`, `photo` | The home page without a photo, and with one |
| `checking`, `warned`, `drawing`, `problem` | The photo is checked, may not work out, is drawn, or something went wrong |
| `finished` | The finished sprite. With a photo chosen in this page load, `seconds` counts from that choice |
| `packs`, `packs dialog`, `waiting for coins` | The packs on the home page, the same over it for somebody with coins left, and a payment that isn't confirmed |
| `packs page`, `coins added`, `prices` | `/coins`, the same after paying, and `/pricing` |
| `sign-in`, `sign-in email`, `sign-in link sent` | The sign-in page, its email field, and the word that the link is on its way |

`photo` can show once more for a moment between `checking` and `packs`, when the server finds the free sprite used. So count visits for each screen, not events.

The account, the page that an emailed link opens, and the policies have only their `$pageview`.

`sign-in finished` starts a new visit, because Google and the emailed link both load the page anew. It has the source of that load and not the first one. `sign-in asked`, right before it, has the first. The address that Google leads back to has the fixed word `signed-in=google`, which the page takes out at once. The word counts only on a page that the server made for a member.

What happens before PostHog has loaded is sent once it has, with its own time. The first `$pageview` has the time at which the page load began.

The page drops any other event, and any field that isn't listed here or in `FIELDS` in `lib/posthog.ts`. Each of these events has:

| Property | Value |
| --- | --- |
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | The link's labels, each only when it is lowercase letters, digits and hyphens, up to 40 characters. `utm_term` names the account that posted |
| `referring_site` | The registered name of the site that led here, such as `example.com`, without what stands before it and without the page. A site on shared hosting is named by its host alone, so `ada.github.io` is `github.io`: the hosts aren't treated as endings, because the name in front is often a person's. Missing for a visit from nowhere, an app, this site itself, the way back from signing in with Google or from Stripe, or an ending that isn't in `lib/visit.ts` |
| `landing_path` | The page the visit began on, from the list in `lib/visit.ts`. Any other is `other`, and every sprite's page is `/sprite/***` |
| `version` | The first 7 characters of the commit that the page was built from. Missing outside Vercel |
| `country` | Two letters from the host's header. The page asks `app/relay` for it, which keeps and passes on no address. Missing when that takes over a second |
| `language` | The browser's, two letters |
| `in_app` | True inside another app's own browser. Some apps on an iPhone open the page in a view that can't be told from Safari, so the true number is higher |
| `$device_type`, `$browser`, `$os`, `$viewport_width`, `$viewport_height` | What the page is open on |
| `$current_url`, `$pathname` | The address now, without its query and without a sprite's id |

The labels, the site and the landing page are those the visit began with, so no event has to be joined to the first.

A visit that begins on a sprite's page counts as shared: `utm_source` is `share`, `utm_medium` is `product` and `utm_content` is `link`. A link with labels of its own keeps those. It isn't one when the sprite is the visitor's own, when the page is only loaded anew, or when they come from this site.

## Heatmaps

`$heatmap_data` has the place of each click on `/`, `/coins` and `/sign-in`, and its `type`: `click`, `rageclick` for clicks repeated on one spot, or `deadclick` when nothing followed. Any other page is dropped in the browser, and a sprite has an address of its own. PostHog's library also notes where the mouse rests. That is dropped too, because the privacy page names only clicks and scrolling.

Scroll depth comes with the `$pageview` or `$pageleave` that ends the stay on one of those pages. `$prev_pageview_max_scroll` is in pixels. `$prev_pageview_max_scroll_percentage` and `$prev_pageview_max_content_percentage` go from 0 to 1.

Click capture is off, so PostHog's clickmap and its toolbar's click counts stay empty. It would send the text and the attributes of what was clicked.

The project's settings turn heatmaps on. The free plan takes three pages and needs them as a list of full addresses. A page has a heatmap only when it is in that list and in `WATCHED` in `lib/posthog.ts`.

## Page errors

An `$exception` has the error's kind, which is `Error` when it isn't on the list `KINDS`, its words, whether code caught it, and for each place in this site's own built scripts the script's address, the function, the line and the column.

The words can quote anything, so each goes only when it is on the list `KNOWN` in `lib/posthog.ts`, which has what browsers and React make errors of. Any other becomes `***`, and so does a part of the code that isn't listed. The place in the code tells which it was. After 500 characters the rest is dropped.

Errors of browser extensions are left out by PostHog's library. It also stops after a burst of the same kind. What a script writes to the console isn't sent. The scripts are minified and their maps aren't uploaded, so a place in the code is one in the built file.

The errors of the last 7 days, by the version of the page:

```sql
select properties.version as version, properties.$exception_list[1].type as kind, properties.$exception_list[1].value as words, count() as errors, uniq(distinct_id) as visits
from events where event = '$exception' and timestamp > now() - interval 7 day group by version, kind, words order by visits desc
```

The loading times that three of four visits stay under:

```sql
select properties.$pathname as page, quantile(0.75)(toFloat(properties.$web_vitals_LCP_value)) as largest, quantile(0.75)(toFloat(properties.$web_vitals_INP_value)) as answer, quantile(0.75)(toFloat(properties.$web_vitals_CLS_value)) as jumped
from events where event = '$web_vitals' and timestamp > now() - interval 7 day group by page
```

## Sales

The stages of buying a pack have the attempt's number as `distinct_id`. `start`, `pack`, `checkout opened`, `checkout failed`, `back paid` and `confirmed` also have the labels and `referring_site` of the visit that the attempt began in, and the first four its `landing_path` too. `back paid` has none of them when the buyer was back before Stripe confirmed the payment. `confirmed` is the sale. Stripe keeps the labels and the site with the checkout until then, because its webhook can be the only one to hear of the payment. On the way back from Stripe the page is loaded anew, so a sprite made after paying is a visit of its own, without the first source. The stage `sprite made` of the same attempt leads to the first source.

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

## From landing to a sale

Every number here counts visits, over the last 7 days. For another span, change the interval.

The funnel by source. A visit counts at each step that it got to, whatever came before it, because a dropped photo has no chooser and a visitor can buy first:

```sql
select properties.utm_source as source, properties.utm_content as content,
  uniqIf(distinct_id, event = '$pageview') as landed,
  uniqIf(distinct_id, event = 'first press') as pressed,
  uniqIf(distinct_id, event = 'photo chooser opened') as chooser,
  uniqIf(distinct_id, event = 'photo chosen') as chosen,
  uniqIf(distinct_id, event = 'photo checked' and properties.outcome = 'passed') as passed,
  uniqIf(distinct_id, event = 'photo checked' and properties.outcome = 'warned') as warned,
  uniqIf(distinct_id, event = 'photo checked' and properties.outcome = 'refused') as refused,
  uniqIf(distinct_id, event = 'make pressed') as make,
  uniqIf(distinct_id, event = 'sprite made' and properties.landing_path is not null) as made,
  uniqIf(distinct_id, event in ('sprite saved', 'sprite shared')) as saved,
  uniqIf(distinct_id, event = 'screen seen' and properties.screen in ('sign-in', 'sign-in email')) as sign_in_opened,
  uniqIf(distinct_id, event = 'sign-in asked') as sign_in_asked,
  uniqIf(distinct_id, event = 'sign-in finished') as sign_in_finished,
  uniqIf(distinct_id, event = 'screen seen' and properties.screen in ('packs', 'packs dialog', 'packs page', 'prices')) as packs_seen,
  uniqIf(distinct_id, event = 'pack') as pack_pressed,
  uniqIf(distinct_id, event = 'checkout opened') as checkout,
  uniqIf(distinct_id, event = 'confirmed') as sales
from events where timestamp > now() - interval 7 day group by source, content order by landed desc
```

`pack`, `checkout opened` and `confirmed` count attempts, whose numbers aren't those of visits.

The time from landing to the first press, and the share of visits without one:

```sql
select quantileIf(0.5)(toFloat(properties.seconds), event = 'first press') as median_seconds,
  1 - uniqIf(distinct_id, event = 'first press') / uniqIf(distinct_id, event = '$pageview') as left_without
from events where timestamp > now() - interval 7 day
```

What is pressed on the finished screen, with other apps' own browsers apart:

```sql
select event, coalesce(properties.file, properties.edit) as what, properties.in_app as in_app, count() as presses, uniq(distinct_id) as visits
from events where event in ('sprite saved', 'share sheet opened', 'sprite shared', 'sprite edited', 'make another pressed') and timestamp > now() - interval 7 day
group by event, what, in_app order by presses desc
```

The time from the choice of the photo to the finished screen. It includes the time the visitor takes to press the make key. How long the drawing itself takes is `seconds` of `drawing made`. There is only one kind of sprite, so no event names it:

```sql
select quantile(0.5)(toFloat(properties.seconds)) as median_seconds, quantile(0.9)(toFloat(properties.seconds)) as slow_seconds
from events where event = 'screen seen' and properties.screen = 'finished' and properties.seconds is not null and timestamp > now() - interval 7 day
```

Sprites and what they cost by source. `drawing made` belongs to no visit, so the cost is the number of sprites times the average cost of a drawing:

```sql
select properties.utm_source as source, properties.utm_content as content, count() as sprites,
  round(count() * (select avg(toFloat(properties.cost)) from events where event = 'drawing made' and timestamp > now() - interval 7 day), 2) as about_dollars
from events where event = 'sprite made' and properties.landing_path is not null and timestamp > now() - interval 7 day
group by source, content order by sprites desc
```

Money in by the same source and content, to put beside it. The prices are those in `lib/pack.ts`, and refunds aren't taken off:

```sql
select sale.properties.utm_source as source, sale.properties.utm_content as content, count() as sales,
  sum(multiIf(toInt(pack.properties.pack) = 10, 3, toInt(pack.properties.pack) = 30, 7, toInt(pack.properties.pack) = 100, 20, 0)) as dollars
from events as sale join events as pack on pack.distinct_id = sale.distinct_id
where sale.event = 'confirmed' and pack.event = 'pack' and sale.timestamp > now() - interval 7 day
group by source, content order by dollars desc
```

The screens that visits see, by the version of the page:

```sql
select properties.version as version, properties.screen as screen, uniq(distinct_id) as visits
from events where event = 'screen seen' and timestamp > now() - interval 7 day group by version, screen order by version, visits desc
```

Whether drawings stop while visitors press the make key, by the hour. Count only `drawing`: the other presses never ask for one. A photo that was refused or got a warning is a press without a drawing too, so it is taken off. In a quiet hour one press can still stand alone, such as one at a limit, so an alert needs a least number of them:

```sql
select toStartOfHour(timestamp) as hour, countIf(event = 'make pressed' and properties.leads_to = 'drawing') as presses,
  presses - countIf(event = 'photo checked' and properties.outcome in ('refused', 'warned')) as expected, countIf(event = 'drawing made') as made
from events where timestamp > now() - interval 1 day group by hour order by hour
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

## Dashboards and alerts

They are set up in PostHog, not in this repo.

| Dashboard | What it shows |
| --- | --- |
| SpriteBooth health | How drawings end, problems, costs, limits |
| SpriteBooth funnel | Visits at each step, the time to the first press, visits that press nothing, screens, presses on a finished sprite, the photo check, from packs to coins |
| SpriteBooth marketing | Visits, sprites and sales by source and content, money in and drawing cost by source, referring sites, first pages, devices, countries |

Alerts are sent by email. Their limits are in PostHog only.

- A drawing failed.
- The payment page or a sign-in email failed. Both are in one alert.
- People press the make key and no drawing ends.
- Today's free sprites are used up.
- Drawings cost more than expected this month.
