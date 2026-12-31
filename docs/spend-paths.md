# Spend paths

Every way a request from outside can cost money, what bounds it and what it can cost at most. Update this page when a path is added or a bound changes.

## Who we pay

- **The AI gateway** draws the raw image, in `api/draw.py`: a trait list and one picture, about $0.075 together. A drawing of a large group costs about $0.08, or $0.107 for a photo that isn't wider than tall, and at most $0.125. The site sends photos of several people only with `GROUP_SPRITES=1`. Its trait list stops at 2,500 tokens too, and what goes from it into the picture's prompt stops at about 3,450 tokens. For any number of people, one value of the list stops at 200 characters and about 60 tokens. A call billed more than the most we count for it prints `OVER THE HOLD` in the function's log, and then that number is too low in the code. `AI_GATEWAY_TOKEN` holds the key. Without it the deployed site checks and draws nothing.
- **TypeSafe's Jev** answers questions about a photo, in `lib/jev.ts`: at most $0.00025 a call.
- **OpenAI's moderation endpoint** says whether a photo is safe, in `lib/moderation.ts`. We reach it through the AI gateway, with the same `AI_GATEWAY_TOKEN`. OpenAI lists it as free and the gateway adds no markup, so we expect $0, not confirmed in the gateway log. The 40,000 checks a day for the whole site bound it either way. OpenAI's data page says that it keeps no copy and trains on nothing. The gateway's own pages say that it keeps no request, and nothing about this endpoint. (All read on 2026-12-27.) If it stops being free or good enough, Azure AI Content Safety is the fallback: it covers the same and hate symbols too, and has 5,000 free pictures a month.
- **Resend** sends mail. Its free plan has no cost per message, but sends 100 a day. Sign-in and support mail share them.

All keys are read on the server only.

## What bounds the check of a photo

Every photo is checked before a free sprite or a credit is taken (`lib/checked.ts`). A photo that is turned away, or that the visitor doesn't go on with, takes neither and costs at most one call to Jev, $0.00025. An unsafe one never gets to Jev. With `GROUP_SPRITES` on, Jev answers one question more in the same call.

- **10 an hour and 30 a day per browser**, told apart by the site's own cookie.
- **30 an hour and 90 a day per browser with a credit**, its member's or one it holds without an account, that is unspent when the check starts.
- **30 an hour and 90 a day per address**, members too, because a cookie is easy to clear. More than for a browser without credits, because people share an address.
- **40,000 a day for the whole site**, so $10 a day at most. `DAILY_CHECKS` sets another number, 0 stops every check, and so does a value that isn't a number. Then only a photo that was checked in the last 24 hours can still be drawn. Visitors without a credit can use 36,000 of them, and the last 4,000 are kept for those with one. Whoever has 400 addresses can use up the 36,000, and then only a visitor with a credit gets a new photo drawn until the day is over.
- **Our page has the same photo checked once a day.** The answer goes to the browser, sealed with a key that only the server has, and comes back with the photo. It counts for that photo in that browser only, and only while `GROUP_SPRITES` and the words of the questions are as they were when the photo was checked. After a switch, or a deploy with other words, a photo that comes back is checked once more. A script can leave it out and gets a new check, which counts toward the limits and can come out differently.
- **No check without a drawing to come.** A saved sprite, a drawing of the photo that already runs, and a visitor with no free sprite or credit left are answered before it. Only a buyer whose failed drawings have reached the day's limit hears so after a check.

The limits are counted before the calls, each in one SQL statement (ADR 0003). A check that fails counts too. When either service gives no answer in 10 seconds, nothing is drawn or taken. We don't know how many safety checks a day the gateway allows. Past that they would fail, and nobody would get a new drawing.

They bound the drawings as well: a browser starts at most 30 different photos a day, or 90 while it has a credit.

We don't stop somebody's checks after a few refusals. That would bound trying small edits of a refused photo until one passes. But the limits above already do, and an honest visitor who picks a few wrong photos would be locked out for a day.

## What bounds a free sprite

- **One per address.** `FREE_SPRITES` in `lib/sprite-api.ts` is how many free sprites one network address gets, now 1. An IPv6 address counts by its /64. The database holds a keyed hash of the address and forgets it 85 days after the start, and then the address gets another. Deleting a sprite or an account doesn't give it back.
- **One per browser.** The browser that got a free sprite gets no other from a new address, such as mobile data or a VPN. It is told apart by the site's own cookie, and nothing else about the device is looked at. The database holds a keyed hash of that cookie beside the address's, and forgets it after a failed drawing, or else together with the address's. The cookie itself lasts 60 days from the last visit to the home page or the page of packs, so a browser that stays away longer counts as new. This stops the casual path only: a private window or a cleared cookie with a new address, or a script, still gets through, and the daily cap stays the ceiling.
- **The daily cap.** `DAILY_BUDGET_USD`, $20 in Production and $2 unless set, is what free sprites may cost in one UTC day. Each start reserves the most its drawing can cost, $0.1055 (`MOST_SPRITE_COST`), or $0.1255 (`MOST_LARGE_SPRITE_COST`) for a photo that the check counts as five or more people while group sprites are on, and is refused when that doesn't fit. The end replaces the reservation with the real cost. At $0.075 a sprite, $20 makes about 265 free sprites a day. A value of 0, or one that isn't a number, stops free sprites. Only the fake generator on a dev server reserves nothing, as it costs nothing.
- **One running drawing per photo and browser.** A second start with the same photo gets the first one, and nothing more is taken. Drawings of other photos can run at the same time, each with a free sprite or a credit of its own. An address and a browser have one free sprite, so one free drawing at a time. Deleting an account while a drawing runs makes room for another of that photo, which needs a free sprite or a credit of its own.
- **The same photo is free.** The browser that sent it gets its saved sprite back.
- **Five give-backs a day.** A failed drawing can still cost money, so an address gets its free sprite back five times in 24 hours. After that a failure uses it up. The browser gets its own back every time, because others at its address can have used up the five. So it can still try at another address, and the daily cap bounds what that costs.
- **A drawing whose server died** gives the free sprite back after six minutes. Nobody knows what it cost, so its whole reservation stays counted for that day.

The free sprite and the reservation are each taken in one SQL statement before the first paid call (ADR 0003).

## What bounds a paid sprite

A drawing uses a credit of the member, or of the browser that bought a pack without an account, when there is no free sprite for it: the address or the browser has used its own, or the daily cap is reached. The page knows this when it loads and sends it along. With group sprites on it also does so when what is left of the cap is enough for one to four people's free sprite and too little for more, and the start still takes the free sprite when that fits. Without that the server uses no credit, so one is never spent unseen when the free sprite goes between loading the page and pressing the button. After a failed drawing the credit or free sprite that came back is the next one until the page has been read again, so a failed free drawing isn't followed by a credit. If the page knows of a free sprite after a failed paid one, the free sprite is next. Back from paying for a pack, the page starts nothing: a drawing always takes a press. A page that knows of nothing left sends no photo and shows the packs. When the server answers that the free sprite has gone meanwhile, the page is read again first. Without coins the packs then come out by themselves, and with coins the page says that this sprite costs one, and waits for the press. The packs go away as soon as there are coins, so none is spent while the page says that there are none. The machine's key says "Costs 1 coin" for a free sprite and a credit alike.

- **One credit per drawing.** A pack is 10 credits for $3, 30 for $7 or 100 for $20 (`lib/pack.ts`), so a credit brings at least $0.20 before Stripe's fee and the sales tax, and a drawing costs about $0.075, at most $0.1055, or $0.1255 for five or more people. The credit is taken in one SQL statement before the first paid call. A unique index allows one drawing per credit, so requests at the same moment can't share one (ADR 0003).
- **Not part of the daily cap.** Paid drawings go on when it is reached and don't use it up. What each cost is in `sprite_runs.cost`, on the rows without a `free_for`.
- **$1.06 of failures a day.** A failed drawing gives its credit back, always and once, and can still cost money. So the failed drawings of 24 hours on the packs of one account or browser may cost ten times the most one of up to four people can, $1.055. A running one, or one whose server died, counts as $0.1055. While group sprites are on it counts as $0.1255, whoever is in its photo, because no row says how many people that shows. A start that could go over that is refused, and the credits stay. So one buyer has at most ten paid drawings running at once, or eight while group sprites are on. Ten of the dearest failures of up to four people reach it, or nine while group sprites are on, 13 at the price of a picture, or about 950 photos that the image model refuses. Deleting the account ends this count along with the credits, so going on costs another pack.
- **A refund or a lost dispute** ends the pack: its unspent credits are gone. A refund of a part of the price does the same.

### A test key on Production sells nothing

Credits count only while the server's Stripe key is of the kind that sold them. Production has the live key since 2026-12-29. Anybody can pay with a test card, so a production server with the sandbox key would give real drawings away outside the daily cap. There the packs aren't for sale while the key is a test one, and credits that a test card bought are worth nothing (`takesTestCards` in `lib/credits.ts`). Both work on a dev server.

## People who share an address

Phones on one carrier, a campus, an office and a home each reach us from one IPv4 address, or a few. Everyone behind it shares its one free sprite, and the first of them to use it leaves none for the others until the 85 days are over. The browser's own count doesn't change that. The page can't tell them apart, so it never says who used it: "The free sprite is used up." or, without coins, the packs. A higher `FREE_SPRITES` lets more of them in, and lets one person who uses as many browsers take that many.

The other way round, somebody with many addresses gets a free sprite on each with a new cookie. An IPv6 customer often has 256 networks of size /64 or more. Only the daily cap stops that, and whoever does it can use up the day's free sprites for everyone.

## Paths

| Path | Paid calls | Bounds | Most per request |
| --- | --- | --- | --- |
| `POST /api/sprite`, free | The photo's check: one to OpenAI through the gateway, one to Jev. Then two to Jev and two to the gateway. A group photo, with group sprites on, makes one call to Jev and not three: the check's, because a group isn't matched. A photo that is turned away ends it after the check | Our own page only (`fromElsewhere`), 300 an hour per address, 2 MB and a real photo, then what bounds the check, then what bounds a free sprite | $0.10575. Five or more people: $0.12525 |
| `POST /api/sprite`, paid | The same | The same checks and a credit, then what bounds a paid sprite | $0.10575. Five or more people: $0.12525 |
| `POST /api/match` | Two to Jev | The access code (10 tries a day per address, 100 in total), our own page only, 20 an hour per address, 500 a day in total. Not part of the daily cap | $0.0005, so $0.25 a day |
| `POST /api/draw` | Two to the gateway | A key that only the site's server can make. The path above is its only caller | $0.105, or $0.125 for five or more people |
| `POST /api/finish` | None, but up to 60 seconds of a function | The same kind of key | Function time |
| `POST /api/support-mail` | One email | Resend's signature, once per message, 20 in 24 hours | One email |
| `POST /api/auth/sign-in/magic-link` | One email | 5 per recipient, 20 per visitor and 80 in total in 24 hours (`lib/auth/email.ts`) | One email |
| `POST /api/generate` | One gateway run | The access code, and only on a dev server with `SPRITE_FOLDER` set, never in production. The script stops at $2 a day | About $0.08 |

Nothing else calls a paid service: the pages, `GET /api/sprite`, deleting a sprite or an account, the rest of sign-in, entering the access code, counting the stages of a purchase (200 reports an hour per address from the browser, 10,000 reports of a start a day in total), the page with those counts, the daily job and the `/cleanup` page.

Buying credits and taking them back after a refund calls Stripe, which charges nothing for opening or looking up a checkout and takes its fee out of a sale. An address gets 40 such calls an hour for buying (`lib/credits.ts`), a guest and a member alike. A guest whose browser sends no cookie gets none, because it could not hold the credits. A sign-in that moves a guest's packs looks up the checkout of each.

The scripts in `scripts/` that call a model run by hand with the keys, never from a request.

## What the access code used to cover

Until 2026-12-30 nobody could draw or buy without a code. Now only `/match`, `POST /api/match` and `POST /api/generate` ask for it. What bounds the others:

| Path | Its bound now |
| --- | --- |
| `/`, `/coins`, `/sprite/<run>` and `GET /api/sprite` | They call no paid service and only read our database. A sprite needs its run's id, which can't be guessed |
| Sending a photo to `POST /api/sprite` | 300 an hour per address, counted before the photo is read |
| The check in `POST /api/sprite` | 30 an hour and 90 a day per address, 10 and 30 per browser, 40,000 a day for the whole site, 36,000 of them without a credit: $10 a day |
| A free sprite | One per address and per browser, and the daily cap: $2 a day unless set |
| A paid sprite | One credit each, bought with real money, and $1.055 of failures a day for each account or browser that bought a pack |
| Opening a checkout, `buyPack` | 40 an hour per address. The payment service charges nothing for one |
| `POST /api/credits/stage` | 200 an hour per address and 10,000 new purchases a day. It writes a few short rows |

A request that is turned away takes a moment of a function, as opening a page does. The hosting's own spend limit is for that (`docs/traffic-and-cost.md`).

## A limit outside the code

All of this depends on our code and database. The provider account's own spend limit is the backstop (ADR 0003), and the code can't check that it is set. Set it before the access code comes off.
