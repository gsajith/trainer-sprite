# Traffic and cost

What each outside service costs, which limit breaks first on a busy day, and what lifts it. `docs/spend-paths.md` says what one request can cost and what bounds it. This page multiplies that by visitors.

Provider prices and limits were read on 2026-12-27 and each has its link. "Measured" means from `docs/cost-log.md`, from the live home page or from the dev database. "Assumed" is a guess to replace once there is real traffic. "Not found" means the provider's public docs don't say. "Not known" is a fact of our account that only its dashboard shows.

## Before launch day

For Gautham. An agent can't do these, except where it says so.

| What | Why | Price |
| --- | --- | --- |
| Deploy once more, so that `DAILY_BUDGET_USD` counts | Production is set to $20 since 2026-12-30, and until the next deploy the cap is still $2. At $20 the free sprites are gone after about 1,100 visitors, and everybody else hears that our servers are overloaded. The table under "What each daily cap allows" has other choices | At most $20 a day, so $620 in a month of 31 days |
| Raise the gateway's team budget and the production key's budget to fit | At either one all drawing stops, paid too. They have to cover the daily cap times the days left in the month, plus about $0.75 for each pack sold | What is drawn |
| Check that the gateway has bought credits, and whether auto top-up is on | Not known. The free tier has [only some models and lower rate limits](https://vercel.com/docs/ai-gateway/pricing). At an empty balance drawing stops too | What is drawn |
| Check the database's plan, and leave Free if it is on it | Not known. Free stops all drawing at [5 GB sent in a month](https://neon.com/docs/introduction/plans#public-network-transfer), about 2,700 server starts | Launch has [no monthly minimum](https://neon.com/docs/introduction/plans#price), then [$0.106 per CU-hour](https://neon.com/docs/introduction/plans#compute) |
| Move email to Pro | Free sends and receives [100 a day](https://resend.com/docs/knowledge-base/account-quotas-and-limits). An agent then has to raise our own cap in `lib/auth/email.ts` | [$20 a month for 50,000](https://resend.com/pricing) |
| Look up Jev's rate limits and balance | Not known. Every drawing needs it, and it has no fallback | [Higher limits are on custom plans](https://docs.typesafe.ai/models#rate-limits), price not found |
| Look at hosting's Spend Management | Not known. A budget that pauses takes the whole site down when it is reached, and without one nothing stops the bill | [No cost](https://vercel.com/docs/spend-management) |
| Check that Managed Payments is on for the live account | Production sells with the live keys since 2026-12-29, and a real purchase was checked end to end, and a test card buys nothing there (`docs/spend-paths.md`). Stripe [reviews who may use Managed Payments](https://docs.stripe.com/payments/managed-payments/eligibility), how long that takes is not found | Fees out of each sale |
| Check that the Google app is published | Not known. See "Google sign-in" | None found |

## What one visitor costs

| What they do | Gateway | Jev | Hosting, at most | Together |
| --- | --- | --- | --- | --- |
| Looks only | $0 | $0 | $0.0001 | $0.0001 |
| Uploads a photo that is refused | $0 expected | $0 when unsafe, else $0.00025 | $0.0001 | $0.0004 |
| Makes the free sprite, of one person | $0.0744 | $0.00075 | $0.002 | $0.077 |
| Makes the free sprite, of a group, with group sprites on | $0.071 to $0.107 | $0.00025 | $0.002 | $0.073 to $0.109 |
| Buys a pack and uses all ten | $0.744 | $0.0075 | $0.02 | $0.77, and Stripe keeps $0.49 of the $3 |

A pack leaves about $1.74 of its $3. If all ten drawings cost the most one can, it leaves about $1.43.

Where these come from:

- **Gateway.** Measured: $0.0738 for the picture (`openai/gpt-image-2.6-sunburst`) and $0.0006 for the trait list (`google/gemini-3.1-flash-lite`). The gateway [adds no markup](https://vercel.com/docs/ai-gateway/pricing). List prices per million tokens: the picture model [$5 for text in, $8 for pictures in, $30 out](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst), the trait model [$0.25 in, $1.50 out](https://ai-gateway.vercel.sh/v1/models).
- **Groups.** The site draws them only with `GROUP_SPRITES=1`. All measured on 2026-12-28 with the trait list included. Two to four people, five photos: $0.071 to $0.074, about as much as one person. Five or more, six photos of 6 to 70 people: $0.074 to $0.082 for a photo wider than tall, and $0.107 for the one that wasn't, whose square picture has nearly twice the output tokens. The list costs $0.0042 at its limit of 2,500 tokens. The most a drawing of five or more people can cost is $0.125, and its start reserves $0.1255. For one to four people it is $0.105, and the start reserves $0.1055. The sums on this page are for one person.
- **Jev.** Two calls for a drawing of one person, none for a group's, and one for the check, each counted at $0.00025. It costs [$0.042 per million input tokens, and half that through 2026-12-31](https://docs.typesafe.ai/models). The numbers here use the full price.
- **Safety check.** OpenAI calls the model [free](https://developers.openai.com/api/docs/models/omni-moderation-latest). What the gateway bills for it is not found.
- **Hosting.** The two numbers are rounded up from the sums under "Hosting".
- **Stripe.** [2.9% and $0.30](https://stripe.com/pricing) for a domestic card, and [3.5% more](https://stripe.com/managed-payments) for Managed Payments: $0.492 of $3. The surcharge for foreign cards, and whether the fee also counts the sales tax, are not found.

## One day of traffic

### Assumptions

All assumed. Change one here, and redo the sums with the formulas below. V is the visitors in a day.

| Name | Share of visitors |
| --- | --- |
| Uploads a photo | 30% |
| Of those photos, refused | 20%, so 24% of V want a free sprite and could have one |
| Buys one pack and uses it the same day | 1%, so 0.1 paid drawings per visitor |
| Signs in by email | 1% |
| Writes to support | 0.1%, and each message counts twice at Resend, received and sent on |
| Falls in the busiest hour | 15% |

Every visitor counts as new, with an address of their own. The database rows count one day, with nothing used earlier that month. The private Match tab isn't counted: at most $0.25 a day, behind its access code.

- Free drawings: 0.24 x V, but no more than the daily cap allows.
- Paid drawings: 0.1 x V.
- Photo checks: free drawings / 0.8 + paid drawings. Once the daily cap is reached, a visitor without a credit is answered before the check, so they cost none.
- Gateway: drawings x $0.0744. Jev: drawings x $0.0005 + checks x $0.00025.
- Hosting: V x $0.0001 + drawings x $0.002.
- Emails: 0.01 x V + 2 x 0.001 x V.

### With the daily cap as it is

`DAILY_BUDGET_USD` is set to $20 in Production, from the first deploy after 2026-12-30. That is about 265 free sprites a day at most. 1,000 visitors make about 240.

| | 1,000 | 10,000 | 100,000 |
| --- | --- | --- | --- |
| Drawings, free and paid | 240 + 100 | 265 + 1,000 | 265 + 10,000 |
| Photo checks | 400 | 1,331 | 10,331 |
| Gateway | $25.30 | $94.12 | $763.72 |
| Jev, with the checks | $0.27 | $0.97 | $7.72 |
| Safety check | $0 expected | $0 expected | $0 expected |
| Hosting, at most | $0.78 | $3.53 | $30.53 |
| Database, plan not known | $0 on Free, $0.64 to $40.70 of compute on Launch | The same | The same |
| Email, wanted | 12 | 120 | 1,200 |
| Email, cost on Free | $0 | $0 | $0 |
| Google sign-in, daily job | $0 | $0 | $0 |
| Stripe's fees, out of $30, $300 and $3,000 of sales | $4.92 | $49.20 | $492.00 |
| **First limit that breaks** | None in this table | The daily cap, at about 1,100 visitors | The same, at about 1,100 |
| **Next** | | Our cap on sign-in mail, at 8,000 visitors, then Resend's 100 a day at 10,000 | Sign-in mail at 8,000, Resend's 100 a day at 10,000, support mail at 20,000 |

### If the daily cap let everybody draw

| | 1,000 | 10,000 | 100,000 |
| --- | --- | --- | --- |
| Drawings, free and paid | 240 + 100 | 2,400 + 1,000 | 24,000 + 10,000 |
| Photo checks | 400 | 4,000 | 40,000 |
| Gateway | $25.30 | $252.96 | $2,529.60 |
| Jev, with the checks | $0.27 | $2.70 | $27.00 |
| Hosting, at most | $0.78 | $7.80 | $78.00 |
| Database, plan not known | $0 on Free, $0.64 to $40.70 of compute on Launch | The same | The same |
| Email and Stripe | As above | As above | As above |
| `DAILY_BUDGET_USD` it takes | $19 | $185 | $1,850 |
| **First limit that breaks** | None in this table | Our cap on sign-in mail, at 8,000 visitors | The same, at 8,000 |
| **Next** | | Resend's 100 a day at 10,000 | Resend's 100 a day at 10,000, support mail at 20,000, then `DAILY_CHECKS` at about 90,000 |

Three limits aren't ranked in these tables. What the database sends goes by server starts, not by visitors (see "Database"). The gateway's budgets are set, but their amounts are kept off this page. Jev's, OpenAI's and Google's rate limits for our calls are not known. Any of them can break earlier than the one named.

At 100,000 visitors with everybody drawing, the busiest hour starts about 85 drawings a minute, and about 35 run at the same moment.

### What each daily cap allows

A start reserves $0.1055, or $0.1255 for five or more people, until its drawing has ended, so the cap also bounds how many free drawings run at once.

| `DAILY_BUDGET_USD` | Free sprites a day | Used up at | Free drawings at once |
| --- | --- | --- | --- |
| $2 | 25 | 105 visitors | 18 |
| $5 | 65 | 270 | 47 |
| $20 | 265 | 1,100 | 189 |
| $50 | 665 | 2,800 | 473 |
| $100 | 1,330 | 5,500 | 947 |
| $200 | 2,670 | 11,000 | 1,895 |

## Our own caps

The limits per browser, per address and per recipient are in `docs/spend-paths.md`. They stop one visitor, not the site. All of them are raised in the code: `lib/sprite-api.ts` for free sprites, `lib/runs.ts` for what failed drawings give back and may cost, `lib/auth/email.ts` for sign-in mail, `app/api/match/route.ts` for matches, `app/match/actions.ts` for the access code and `lib/checked.ts` for photo checks.

| Cap for the whole site | Now | What raises it | What a visitor sees at it |
| --- | --- | --- | --- |
| Free sprites a day | $20 in Production, $2 unless set | `DAILY_BUDGET_USD` | "Our servers are overloaded right now, try again in a bit!" Paid drawings go on |
| Photo checks a day | 40,000 unless set, and 90% of it for visitors without a credit | `DAILY_CHECKS` | "Too many photos at once.", with the time to wait. Only a photo checked in the last 24 hours can still be drawn |
| Sign-in emails | 80 in 24 hours | The code, `lib/auth/email.ts` | The page says that a link was sent, and none comes. Google still works |
| Support mail passed on | 20 in 24 hours | The code, `app/api/support-mail/route.ts` | Nothing. The message is only in Resend's dashboard |
| Matches on the private tab | 500 a day | The code, `app/api/match/route.ts` | "That's the limit for now. Try again later." |
| Tries at the access code | 100 in 24 hours, right ones too | The code, `app/match/actions.ts` | "Too many tries. Try again later." Only the Match tab asks for it |
| Events about the site's health, without a drawing that ran | 250 in 24 hours of each of 21 kinds | The code, `lib/health.ts` | Nothing. PostHog hears no more of that kind |

While the database answers, those events are at most 5,250 a day, so about 163,000 in a month of 31 days. PostHog's free plan takes [1 million events a month](https://posthog.com/pricing), and the rest is for drawings that ran, the stages of buying a pack and what the pages send. `docs/analytics.md` lists the kinds, with `never ended` once for paid and once for free.

With both mail caps full, the site needs 120 emails a day: 80 for sign-in, and 20 support messages that each count as received and as sent. That is more than the free plan's 100, so the last ones fail.

A changed setting counts [only after a redeploy](https://vercel.com/docs/environment-variables).

### How many visits a month fit PostHog's free plan

| What | Free in a month | What a visit takes | Visits |
| --- | --- | --- | --- |
| Events | 1 million, less at most 163,000 about the site's health | 4 or 5 when it only looks: the page view, the first screen, the loading times in one or two events, and the leaving. About 22 when it makes a sprite, with the server's event and a few changes to the picture. A purchase adds about 10. Assumed: 14 on average | About 60,000 |
| Heatmaps | [Not counted](https://posthog.com/docs/toolbar/heatmaps), for 3 pages at most | One event for every 5 seconds with a click | No limit found |
| Page errors | [100,000](https://posthog.com/pricing) | 0 when nothing breaks | An error on every visit would use them up at 100,000 |
| Recordings | 5,000 | 1 | 5,000 |

So recordings run out first. After that the events go on, and only the recordings of the rest of the month are missing. The billing limit stays at $0, so nothing is charged. Each visit also asks `app/relay` once for the country.

## Each service at its limit

"Closed" means nobody can draw. "Slow" means that some requests fail or wait, and a later try works.

| Service | Limit on today's plan | At the limit |
| --- | --- | --- |
| Gateway, budgets | Set, amount kept off this page. The gateway answers [402 until the period resets](https://vercel.com/docs/ai-gateway/observability-and-spend/budgets) | **Closed**, paid too. "Failed to render the sprite. Please try again.", and the credit or free sprite comes back (to one address only a few times a day). A new photo's check fails already, with nearly the same words and nothing taken |
| Gateway, credits | Balance and auto top-up not known | **Closed**, the same way |
| Gateway, rate | The free tier has [lower limits per model](https://vercel.com/docs/ai-gateway/rate-limits), numbers not found. With bought credits only the provider's limits apply | **Slow**. A 429 fails that drawing, and our code doesn't try again |
| Picture model | OpenAI's limits [vary by tier and account](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst). What the gateway gets is not found | **Slow**, the same way |
| Trait model | Not found for calls through the gateway | **Slow**, the same way. Without the list nothing is drawn |
| Safety check | OpenAI's own customers get [250 to 5,000 requests a minute](https://developers.openai.com/api/docs/models/omni-moderation-latest) by tier. What the gateway gets is not found | **Slow**: "Failed to render the sprite. Please try again." **Closed** if there is a daily limit |
| Jev | Requests and tokens per second, [shown in its console only](https://docs.typesafe.ai/models#rate-limits). Not known. Balance, recharge and spend limit not known | **Slow** at the rate, **closed** without credit. Our code doesn't try again |
| Stripe | [100 requests a second, 25 per endpoint](https://docs.stripe.com/rate-limits). A purchase takes about two | "Checkout didn't open. Try again." Drawing goes on. A webhook that fails is [sent again for up to three days](https://docs.stripe.com/webhooks) |
| Email | [100 a day and 3,000 a month, sent and received together, and 10 requests a second](https://resend.com/docs/knowledge-base/account-quotas-and-limits) | Sign-in links don't come, and the page doesn't say so. Drawing goes on |
| Google sign-in | A [rate limit on new users](https://support.google.com/cloud/answer/9028764), shown in its console only | Google shows its own error. Email links still work |
| Database | Depends on the plan, not known. See "Database" | **Closed**, and nobody can sign in or see a sprite |
| Hosting | [No fixed number of functions at once](https://vercel.com/docs/functions/limitations) | A paused project shows [503 to everyone](https://vercel.com/docs/errors/deployment_paused): the whole site is **closed** |
| Daily job | [100 jobs per project](https://vercel.com/docs/cron-jobs/usage-and-pricing), we have one | Nothing visible. Every start of a drawing cleans up expired sprites too |

### Database

It is Neon Postgres, bought through Vercel's marketplace. The plan, the largest size it may grow to and any spending limit are not known: check the dashboard.

What a drawing takes, measured on the dev database: one grey mannequin, about 1 KB as text. Each server also reads the example sheet (1.24 MB, 1.67 MB as text) and the reference sprites (0.19 MB as text) once, then keeps them in memory: about 1.86 MB for each server that starts. A finished sprite adds about 16 KB, a guest's for 30 days and an account's for good. Reading it back to show it sends up to about 21 KB as text each time, so up to about 0.7 GB for 34,000 sprites shown once.

| | Free | Launch |
| --- | --- | --- |
| Data sent | [5 GB a month](https://neon.com/docs/introduction/plans#public-network-transfer), about 2,700 server starts. Then the database stops until the next month | [500 GB, then $0.09 per GB](https://neon.com/docs/introduction/plans#public-network-transfer). 34,000 drawings read about 0.03 GB of mannequins, plus 1.86 GB for every 1,000 server starts |
| Compute | [100 CU-hours a month, up to 2 CU](https://neon.com/docs/introduction/plans#plan-overview). At 2 CU all the time that is 50 hours | [$0.106 per CU-hour, up to 16 CU](https://neon.com/docs/introduction/plans#plan-overview). A day costs $0.64 at 0.25 CU and $40.70 at 16 CU |
| Storage | [1 GB](https://neon.com/docs/introduction/plans#storage), about 60,000 sprites. Then writes fail, so no drawing starts | [$0.35 per GB and month](https://neon.com/docs/introduction/plans#storage) |

Which size a busy day needs was not measured. If the dev and production databases are in one Neon project, they share these allowances. That is not known either.

### Hosting

The account is on Pro, which costs [$20 a month and includes $20 of usage](https://vercel.com/docs/plans/pro-plan). The home page was served from `iad1` when read, so its prices are used: [$0.128 per CPU-hour, $0.0106 per GB-hour, $0.15 per GB sent, $0.06 per GB between the network and a function, $2 per million requests](https://vercel.com/docs/pricing/regional-pricing/iad1), and [$0.60 per million function calls](https://vercel.com/docs/functions/usage-and-pricing).

- **Looking.** Measured: 22 files and 0.36 MB, for the live page as it was read plus the machine's first three examples. The other examples load one by one while the row steps, five now, 10 files and 0.1 MB more. That is $0.0001. The function's part is under $0.00001, with 0.1 s of CPU and 0.3 s of running assumed.
- **Drawing.** About 47 seconds of functions: 25 for the site's own, 21 for `api/draw.py` and 1 for `api/finish.py`. At [2 GB, the default](https://vercel.com/docs/functions/limitations#memory-size-limits), that is $0.0003. Assumed: 2 s of CPU ($0.0001), 25 calls and 6 MB moved between functions ($0.0013 at most). Together under $0.002.

These are the most it costs. With [Flat Rate CDN](https://vercel.com/docs/pricing/flat-rate-cdn), Pro includes 1 million requests and 1 TB a month, about 45,000 visitors, and one day over that isn't billed. Whether it is on is not known. Neither is Fluid compute. The prices above are Fluid's.

`api/finish.py` cleans one picture at a time per server. When many end at once and Vercel puts them on one server, a picture waits up to 20 seconds and gets one more try. After that a drawing that is paid for fails. This was never tested under load.

### Google sign-in

Whether the app is published or in testing is not known. An app in testing lets in [only up to 100 listed users](https://support.google.com/cloud/answer/15549945). The same page makes an exception for apps that ask only for the name, email address and profile. The site asks for just those (`email`, `profile`, `openid`), so by Google's docs a visitor could sign in even in testing. Publish it anyway, and try it before launch with an account that isn't on the list.

## What lifts each limit

| Limit | What lifts it | Price | How long | Who |
| --- | --- | --- | --- | --- |
| Free sprites a day | `DAILY_BUDGET_USD` and a redeploy | About $0.075 a sprite | One redeploy, not measured | Gautham |
| Gateway budgets | The gateway's Budgets page | None | [Within a few minutes](https://vercel.com/docs/ai-gateway/observability-and-spend/budgets) | Gautham |
| Gateway credits | Buy some, or turn on auto top-up with a monthly limit | What is drawn, and [payment fees may apply](https://vercel.com/docs/ai-gateway/pricing) | Not found | Gautham |
| Gateway and provider rates | Bought credits, then [ask Vercel's sales](https://vercel.com/docs/ai-gateway/rate-limits) | Not found | Not found | Gautham |
| Photo checks a day | `DAILY_CHECKS` and a redeploy | At most $0.00025 a check | One redeploy, not measured | Gautham |
| Jev's rate | [A request form](https://docs.typesafe.ai/models#rate-limits) | Not found | Not found | Gautham |
| Sign-in and support mail | Resend Pro first, then the caps in the code | [$20 a month for 50,000, then $0.90 per 1,000 if turned on](https://resend.com/pricing) | Plan change not found. The code needs a pull request | Gautham for the plan, an agent for the code |
| Database | Launch, in Vercel's storage settings | See "Database" | [When the database next restarts](https://neon.com/docs/introduction/plans) | Gautham |
| Hosting | Raise the budget, and [resume a paused project by hand](https://vercel.com/docs/errors/deployment_paused) | The usage | A few minutes | Gautham |
| Stripe's rate | [Ask Stripe's support](https://docs.stripe.com/rate-limits) | Not found | Not found | Gautham |

## Where the money stops

If every cap in our code failed, only the provider's own limit would be left.

| Service | Its own limit | Set? |
| --- | --- | --- |
| Gateway: pictures, traits, safety check | A monthly budget for the team and one for the production key. The request that crosses one [can still finish](https://vercel.com/docs/ai-gateway/observability-and-spend/budgets), so drawings running at that moment go over it | Both set, amounts kept off this page |
| Jev | Not found in its docs | Not known, check the dashboard |
| Hosting | [Spend Management](https://vercel.com/docs/spend-management). It stops the bill only when set to pause, and checks every few minutes. It doesn't count the gateway or the database | Not known, check the dashboard |
| Database | A [spending limit](https://neon.com/docs/introduction/spending-limits) on Launch and Scale. It stops the bill only when set to suspend services, and then all drawing stops too. It can take 1 to 2 hours to notice. Free can't cost anything. Whether it works for a database bought through Vercel is not found | Not known, check the dashboard |
| Email | Free can't cost anything. On Pro, [sending past the quota is off until turned on](https://resend.com/docs/knowledge-base/account-quotas-and-limits) | Free, so nothing to set |
| Stripe | None needed, as it takes its fee out of a sale. A refund [doesn't return the fee](https://stripe.com/pricing) | Not needed |
| Google sign-in | No price found | Not needed |

## Settings

Every setting the site reads, and the service it belongs to. Only the ones in bold move a limit or a cost.

| Setting | For |
| --- | --- |
| **`DAILY_BUDGET_USD`** | Free sprites a day |
| **`DAILY_CHECKS`** | Photo checks a day |
| `GROUP_SPRITES` | Our own code. With `1` a photo of several people gives one sprite of all of them, and the photo check lets children pass, and photos of several people with a warning. Anything else is off. Off in Production until issue #178. The check stays one call to each service. What a group's drawing costs is under "What one visitor costs" |
| `AI_GATEWAY_TOKEN` | Gateway: the picture, the trait list and the safety check |
| `TYPESAFE_API_KEY` | Jev. Also signs the access cookie, the hashes and the calls to the Python functions |
| `DATABASE_URL` | Database |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_30`, `STRIPE_PRICE_ID_100`, `STRIPE_WEBHOOK_SECRET` | Stripe. Nothing is sold until all three prices are set, and with the key set a build stops when one is missing |
| `RESEND_API_KEY`, `EMAIL_FROM` | Sign-in mail |
| `RESEND_RECEIVING_API_KEY`, `RESEND_WEBHOOK_SECRET`, `SUPPORT_EMAIL`, `SUPPORT_FORWARD_TO` | Support mail |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Sign-in, which runs on our own server and database and costs nothing more |
| `CRON_SECRET` | The daily job, one function call a day |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | PostHog: recordings of visits. Each one also costs the hosting some function calls and data, because it goes through `app/relay` |
| `MATCH_ACCESS_CODE`, `PHOTO_FINGERPRINT_SECRET` | Our own code, no service |
| `VERCEL_PROJECT_PRODUCTION_URL`, `NODE_ENV` | Set by Vercel and Next.js |
| `SPRITE_FAKE`, `SPRITE_FAKE_PICTURE`, `SPRITE_FOLDER`, `PAIRS_FOLDER`, `SPIN_FOLDER`, `PHONE_HOST`, `LOCAL_SPRITE_COMMAND`, `VERCEL_OIDC_TOKEN`, `CHECK_FAKE` | Dev server only |
