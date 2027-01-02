# trainer-sprite

A web tool that turns a photo of a person into a pixel trainer sprite. The home page takes a photo and gives a trainer sprite, once the site has a provider key. Until then it says that sprites aren't available yet. Search engines are told not to index it. The plan is in [issue #1](https://github.com/gsajith/trainer-sprite/issues/1), the terms are in `GLOSSARY.md` and the decisions are in `docs/adr/`.

## Run

Needs Node 24.

```sh
npm ci
npm run dev
```

`npm run dev` picks a free port and writes the site's address to `.dev-url`. The file goes when the server stops. Only this machine can reach the server. Next.js refuses a second server in the same folder. When the database lacks a column that `db/*.sql` has, the server doesn't start and names it: run `npm run migrate` (see Deploy) with the dev database's address first. The site also starts without a database.

When `MATCH_ACCESS_CODE` or `TYPESAFE_API_KEY` is missing, `npm run dev` makes it up for that run and says so. Without the key it also turns on the fake generator (see "From photo to sprite"), because Jev refuses a made-up one. The home page opens for everybody, and the Match tab asks for the access code. With both made up, `npm run access-cookie` prints the cookie that opens the Match tab of that server and no other. It is new after every start. In a private window's console, set it with `document.cookie = "<what it printed>"` and reload. In a window that has once been given an access code on localhost, on any port, delete the old `match-access` cookie first: a page can't replace it, and the browser says nothing. The home page still needs `DATABASE_URL`. `next build` and `next start` make nothing up, so a production site without `TYPESAFE_API_KEY` stays closed, and without `MATCH_ACCESS_CODE` its Match tab does.

In a new git worktree, run `bash scripts/worktree-setup.sh` instead. It links the env files from the main checkout, installs, and starts the dev server in the background, logging to `.dev-server.log`. The server stops when the worktree is removed. Orca runs the script for every worktree it creates.

## From photo to sprite

The home page shrinks the photo in the browser, which also drops its location. `app/api/sprite` makes sure it is a photo, has it checked (`lib/photo-check.ts`), takes the free sprite of the address and browser and its share of the daily cap, or else a credit of the member or the browser, and hands it to the generator in `lib/sprite-generator.ts`. That asks Jev which reference trainer is closest, has `api/draw.py` draw with that trainer's mannequin, and has `api/finish.py` clean the picture. The photo is never stored. The log gets the outcome and the cost of each sprite, about $0.075.

The check asks a moderation service whether the photo is safe and then Jev whether a sprite can be made of it. Some photos are refused. For others the visitor is warned and may go on: of several people, the one nearest the camera is cut out and drawn. The page hears only which of three warnings it is, and never why a photo was refused, because that would tell people how to get around it. With a started drawing it also hears where the nearest person is, and `lib/scene.ts` starts the finished sprite beside them. `/screens?state=done-low` shows it.

The finished sprite stands on a picture that the visitor arranges and saves (`app/machine/output.tsx`): on their photo, a meadow, a plain color or nothing, with up to six buddies beside it. All of that happens in the browser, and no photo is sent for it. The buddies come from an open collection on another site, which the browser asks directly (`lib/creatures.ts`). `lib/scene.ts` says where things lie, in the pixels of the full-size picture, and the page and the files are drawn from that. The PNG is written without a canvas (`lib/png.ts`), because some browsers change the colors a page reads from one. Only the photo passes through a canvas.

`GROUP_SPRITES=1` changes the rules (`lib/groups.ts`), and anything else leaves them as they are. A child is then no refusal, unless somebody in the photo is naked, in underwear or bare-chested without swimwear. Several people are still a warning, with a different second line, and whoever goes on has the whole photo drawn, however many they are. The sprite then shows all of them. It is off in production until issue #178.

Each drawing is a run, a row in `sprite_runs` (`lib/runs.ts`) with its kind and what it cost. The route replies as soon as the run starts and draws after that, so leaving the page loses nothing: the page asks how the run goes, a reload at the sprite's address goes on with it, and the box under the machine on the home page shows what is being made beside what was made before (`ownSprites`). A cookie from `proxy.ts` tells browsers apart. The row has a keyed fingerprint of the photo (`lib/fingerprint.ts`). A browser has one running drawing of a photo at most, and a second start with that photo gets that one, so two tabs can draw two photos at the same time. The box shows both. A guest's finished sprite stays for 30 days, and an account's until its maker deletes it or the account. The same photo from the same browser gets it back without a new drawing. A failed run stays for a day.

A network address gets one free sprite (`FREE_SPRITES` in `lib/sprite-api.ts`) and a browser gets one, so a visitor who has used either gets no other. All free sprites together cost at most `DAILY_BUDGET_USD` per UTC day. `docs/spend-paths.md` lists every way a request can cost money and what bounds it. On the dev server each browser counts as an address of its own, so a private window can try again.

A sprite has one page, `/sprite/<run id>`, from the start of its drawing on. Search engines are told to skip it. The home page takes that address over in place, without loading anything, so the photo stays on screen (`follow` in `app/sprite-maker.tsx`). A reload there gets the sprite's own page, `app/sprite/[run]`, which has no photo. A drawing that fails leads back to `/`. The address can't be guessed, and whoever has it may see the sprite, also while it is drawn. The browser that made the sprite can delete it there, with its fingerprint, and so can the member whose it is, in any browser. The run's id stays, so nobody can use it again. A daily job at 04:00 UTC, `app/api/cron/expired-sprites`, does the same for what is past its time. It also deletes expired sign-in rows. Vercel calls it (`vercel.json`) and shows `CRON_SECRET`.

`api/draw.py` and the Match tab's `one_sprite.py` send the image model the same requests, through `scripts/spike/generate.py`. The self-test of `scripts/spike/draw.py` compares them. For a photo of two to four people, which the site asks for with `GROUP_SPRITES=1` only, `scripts/spike/group.py` makes the requests: one picture of everybody, on a canvas that goes by who is in it. For five or more, `scripts/spike/large_group.py` does, on a canvas that goes by the shape of the photo. The trait list counts them, and describes the nearest first until its reply ends. Everybody it didn't get to is drawn from the photo alone, so a list that is cut off still gives a picture. The number of people comes back with it.

`next dev` runs no Python functions, so local work uses a fake generator. It draws a plain figure and calls nothing:

```sh
SPRITE_FAKE=1 vercel env run -e development -- npm run dev
```

On the dev server the fake generator leaves the daily cap alone. Every worktree uses the one dev database, so its drawings would otherwise use up the cap for the others, whose pages then say that our servers are overloaded (a 429). `DAILY_BUDGET_USD=0` shows that answer on purpose. The free sprite still counts: the second photo in one browser gets a 403, and a private window starts again.

With `SPRITE_FAKE=slow` the figure takes 10 seconds, enough to reload the page meanwhile. With `SPRITE_FAKE=refused` or `failed` it answers with that problem instead, and with `SPRITE_FAKE=wide`, `square`, `tall`, `large-wide`, `large-square`, `large-tall` or `large-upright` with a group sprite of that shape. Without a shape and with `GROUP_SPRITES=1` it draws a group when the check counts one. The check is a fake too then and finds nothing wrong. `CHECK_FAKE` names what it finds instead: one refusal, such as `CHECK_FAKE=under-18`, or flaws, such as `CHECK_FAKE=several-people,dark`. A number says how many people it counts: `2`, `3`, `4`, or `more` for five and up. The names are in `lib/photo-check.ts`. Production ignores both variables.

Sprites are on for the deployed site (2026-12-30). To turn them on for another one, load both sets of private pictures into the production database (see the Match tab for the first), then set `AI_GATEWAY_TOKEN` on the Vercel project's Production environment and redeploy. From then on, every sprite costs money, whoever makes it. `docs/spend-paths.md` says what bounds that.

```sh
vercel env run -e development -- uv run --managed-python --python 3.12 scripts/load-drawing-pictures.py "<sprite folder>"
```

That loads the example sheet and the grey mannequins, from the folder the next section describes. It prints the database host, and any host but the dev one needs `--yes`. A running server keeps the example sheet it has read, so restart it, or redeploy, after a load.

## Screens

`/screens` shows every state of the site with made-up data, by a link of its own: `/screens?state=waiting`. It calls no model and sends no mail. The controls under it change the look live, and the address keeps what was changed. Add `&bare` to hide them. `/screens?state=chosen&play` presses the key by itself, so it plays the whole move from the photo to the sprite. `/screens?state=waiting&arrive` plays only the sprite's way from the wait to the finished screen, again with `R` or after a change to a value. `/screens?state=done&jiggle` does the same for the small jumps of a finished sprite that is left alone. "Sprite" under the controls shows the same states with a group sprite and its photo, both drawn in code. The states are in `app/screens/states.tsx` and the values in `lib/look.ts`.

It exists on a dev server only. Its people come from the folder `PAIRS_FOLDER` names, and without it from `public/examples`. That folder lies outside this repo, because the photos in it may not be public. It holds one folder per person in the row, named like `01-coat`, and one named `you` for the visitor, each with a `photo.jpg` and a `sprite.png`. Without it the home page's row has only the visitor's place, as in production.

The examples on the home page's machine are public and lie in `public/examples`. `SOURCES.md` there names the page each photo comes from.

```sh
PAIRS_FOLDER="<pairs folder>" npm run dev
```

`/screens?state=spin` is the slot machine spin for the launch video. The coin goes in by itself, and `R` plays it again. The controls set the motion, and "Copy link for recording" gives the address with `&bare`, for a window of 1080 x 1350. Its pairs come from the folder `SPIN_FOLDER` names, which lies outside this repo too. `slot-1`, `slot-2`, `slot-3` and `yours` are what the reels stop on, from left to right, and folders named like `reel-coat` only pass by. Each holds a `photo.jpg` or `photo.png` and an 80 x 80 `sprite.png`. A slot without its pair shows a placeholder. `&set=2` stops on the four slots in the folder `set-2` in there. With `&take` the sprite of `yours` then moves on to the finished screen, in one take. There `0` to `3` set the outline, `S` switches the shadow and `P` saves the picture. With `&take&demo` that screen shows fewer controls, and it scales the sprite, drags it into place and saves by itself, at the same moments each time. `window.__take` lists when and where, for a pointer drawn over the recording, after the place of the photo. `npm run take-steps` plays both sets and prints that list for each with the commit, so take the numbers from it right before a recording. `&creature=` with a name from the collection that `CREATURE_SOURCE` names puts that buddy beside the sprite. That screen shows the whole photo when the folder `yours` has it as `photo.png`, beside its crop `photo.jpg` and a `crop.json` that says which part of it the crop is: `{ "left": 0.29, "top": 0.1, "width": 0.41 }`, in parts of the whole.

To open it on a phone, share the server on a private network and put this computer's name there in `PHONE_HOST`.

## Match tab

`/match` takes a photo and shows the three closest reference trainers. It is private: no page links to it, and it asks for an access code. Its settings come from the Vercel project, so start the server with them:

```sh
vercel env run -e development -- npm run dev
```

It matches by the number of people, then build, then pose, and ignores clothes. It compares Jev's answers about the photo with its answers about each sprite's pose in `lib/sprite-poses.json`. After changing the pose questions in `lib/questions.ts`, write that file again with `vercel env run -e development -- node scripts/tag-sprites.ts`, which costs about half a cent.

The reference sprites aren't ours to publish, so they live in the database and never in this repo. Load them once per database, from the examples folder that holds `trainer-all/`:

```sh
vercel env run -e development -- npm run migrate
vercel env run -e development -- uv run --managed-python --python 3.12 scripts/load-reference-sprites.py "<examples folder>" "<kept list>"
```

The kept list is a text file with one sprite number per line, and the matcher picks from those only. The script prints the database host it writes to, and any host but the dev one needs `--yes`. Check that line: `vercel env run -e production` can't read a sensitive `DATABASE_URL`, and the one in `.env.local` is used instead. To pick from all of them, load again without the list. A running server keeps the sprites it has read, so restart it, or redeploy, after a load.

### From match to sprite, on the dev server only

With `SPRITE_FOLDER` set, the page goes on to generate a sprite from the photo and the chosen mannequin. Every new picture costs $0.04 to $0.08.

```sh
SPRITE_FOLDER="<sprite folder>" vercel env run -e development -- npm run dev
```

The folder holds `examples/pairs/`, `style/mannequins-all/kept/` and `style/mannequins-v2/`, and lies outside this repo. Photos and results are saved in its `generated/` folder, one folder per photo. A file named `HOLD` in there stops all new pictures. Pictures cost at most $2.00 a day. To change that for one day, write the dollars to `generated/calls/2026-01-31/limit.json`, with that day's date. It takes up to 10. `scripts/spike/one_sprite.py` does the work and needs `uv`. The gateway token from `vercel env run` lasts 12 hours, so restart the server when pictures fail with a 401. In production this step doesn't exist, whatever is set.

A trainer sprite is drawn twice, by the chosen hosted model and by an open local model, so one upload gives four pictures: raw and cleaned for each. The local model runs on a PC with a graphics card, not on the Mac, and costs nothing. `scripts/spike/one_local.py` asks it through the command that `LOCAL_SPRITE_COMMAND` names, and its header says how that command is called. The picture starts from a grey mannequin, and a photo adapter on the model looks at the photo. By default that is one plain standing mannequin for every photo, almost all drawn over, so the pose comes from the photo. The person cut out of the photo and the mannequin are both on a key color, magenta, or green for pink or purple clothes. `scripts/spike/key_tint.py` takes that color out by its tint before the cleanup, here and on `/cleanup`. `scripts/spike/ways.json` lists this way, K, and four older ones on white, and the page has a switch for them. When the figure of a raw picture reaches an edge of it, as when the feet are cut off, the page says so under that picture, and `/cleanup` does too. Some tries fail, with a third or tangled leg, a missing hand or missing feet: 4 of 12 in a test with three photos, and 3 of the 6 with a hard pose, a kick or a crouch. Draw those again: it is free. Cutting the person out of the photo needs macOS and the `swift` command. The model, its ids and its setup live with that command, outside this repo. One picture takes about a minute: 35 seconds to load the model and 8 to 15 to draw. While the PC is busy with something else, the page says so and tries again every minute, 10 times. When the PC is off or the variable isn't set, the local side says that and the hosted pair still shows.

### Tuning the cleanup, on the dev server only

With `SPRITE_FOLDER` set as above, `/cleanup` lists every raw picture in the folder: the Match tab's own and those in the `raw/` of each `model-test-*` folder and of `issue-46-cleanup`. Each step of the cleanup has a switch, and the Light, Full and Standard presets are the modes of `scripts/spike/clean.py`. Standard is the cleanup new sprites get on the Match tab, with at most 16 colors. For a trainer it reads the blocks along grid lines that bend to the drawing, takes no rows or columns out of the face when a figure drawn in up to 1.1 times the rows has to get smaller, and limits the colors, chosen on the figure as it was drawn, before it sets the shades. The colors that stay are the ones that as a set leave the figure closest to its own colors. Greys stay grey, and beige cloth gets no skin shade. A figure keeps the height the model drew when that is 76 to 80 rows for a trainer or 26 to 32 for overworld, and else goes to the nearest of those. A trainer's outline is black all around, where the reference trainers are 39 to 68% black. Light and Full show beside the raw picture and the chosen mix. "Save as favourite" keeps one mix per sprite type in the folder's `cleanup-favourite-*.json`. The steps are listed in `scripts/spike/steps.json`, which the page and the script both read. It calls no model and costs nothing. Results are kept in the folder's `cleanup-cache/`, which can be deleted at any time. In production this page doesn't exist either.

### Checking a cleanup change

Raw pictures, sprites and marks stay outside the repo, so these take folders and files as arguments. Run each with `uv run --managed-python`.

A folder named `hard/` beside a folder of raw pictures holds drawings that once showed a fault the test trainers don't show. `compare_settings.py`, `same_as_main.py`, `size_sheet.py` and `count_marks.py` read it too when `--raw` names the folder beside it. `clean.py` doesn't, so `size_sheet.py --beside` names those drawings and leaves them out. To add one, copy the raw picture in as `<photo>_<model>_trainer_<try>.png` and give the photo a few words in `scripts/spike/pictures.json`.

- `scripts/spike/compare_settings.py --raw DIR --a= --b=--no-together --out DIR` cleans every picture with two sets of `clean.py` switches and writes sheets with the raw picture, A and B, each with its face enlarged. The most changed come first and the identical ones last. `--a` and `--b` also take folders of sprites, so it can show main beside your branch. `--out` has to be new or empty, here and in `same_as_main.py`.
- `scripts/spike/lost_colors.py --before DIR --after DIR` lists, for each sprite, the colors that many pixels lost, what they are now and where on the figure, and counts the eye whites that turned duller. The sheet shows the same lines. Its list goes in the first message about a change.
- `scripts/spike/same_as_main.py --raw DIR` runs main's cleanup and yours on every saved raw picture and lists those whose pixels differ. `git fetch` first. Add `--out DIR` to keep both sets of sprites, and `--jobs 3` to run three cleanups at once, which helps little unless other work keeps the computer busy.
- `scripts/spike/lost_tint.py --before DIR --after DIR` lists the sprites where more than 40 pixels turn from a color into grey or black. For a color fix, the list goes in the approval message.
- `scripts/spike/count_marks.py --marks FILE.csv` counts marks given by eye. The script's header says what columns the file has, and `scripts/spike/marks.md` what is ok for eyes, glasses and mouths. With `--raw DIR` it names the pictures without a mark.
- `scripts/spike/group_sheet.py --out DIR --step finish|blind|sheet` makes the results sheet for photos of several people (issue #146), with its own cleanup from before the finish step had one. It cleans one wide picture of everybody, figure by figure, or one picture per person, writes a tile per person in random order for judging, and then a page that reads at 390 px wide. The script's header lists the files it needs.
- `scripts/spike/candidate.py --out DIR --step prepare|draw|sheet|table` compares the image model with one cheaper candidate on the same photos (issue #295): the paid calls, a sheet with the names hidden, and the results table. `--step draw --replay` reads the saved replies and calls nothing. A photo can name one of the prompts written for the candidate (`prompts/candidate.v*.txt`). The script's header lists the files and variables it needs. `docs/research/candidate-image-model.md` has the outcome.
- `scripts/spike/family_sheet.py --out DIR --step finish|sheet` does the same for family photos, where people overlap and are cleaned as one figure. It shows each raw drawing beside its cleaned sprite, and once more on a roomier canvas.

The sheet scripts label each test picture with the words in `scripts/spike/pictures.json`.

### Checking a change to the drawing step

- `scripts/spike/draw.breaks` lists what the self-test of `scripts/spike/draw.py` has to notice, such as a request without the photo. `scripts/breaks.py` breaks each in a copy of the repo and fails when the self-test stays green, or when the text to break is gone. A new promise about the drawing step gets a break there. To run only the breaks: `uv run scripts/breaks.py scripts/spike/draw.breaks`. `scripts/spike/clean_large.breaks` does the same for large groups. Both are too slow for GitHub, so `.github/local-checks` runs them on a pull request's head. `scripts/self-tests.sh` runs any `.breaks` file that isn't listed there.
- `scripts/spike/same_requests.py --folder "<sprite folder>" --photos DIR --lists DIR` makes the requests to the provider with main's code and with yours, from saved photos and trait lists, and compares them byte for byte. `git fetch` first. It calls no model. It exits 1 when a request differs, when either side fails to run, and when the lists don't cover both the magenta and the green background, for each of one, two, three and four people. `--people 1`, which can be repeated, compares just those. A trait list written by hand does as well as a saved one.

## Self-tests of the Python scripts

`bash scripts/self-tests.sh scripts/spike` runs every script's self-test, parses each file on the oldest Python its header allows and fails a constant assigned twice. At the end it prints the seconds of each, and fails when they add up to more than half of what GitHub's job may take. A slow or busy computer can cause that too.

## Finish step

`api/finish.py` turns a raw picture from a model into a trainer sprite on the deployed site. Vercel runs it as a Python function beside the Next.js app, and only the site's own server can call it, through `lib/finish.ts`. It runs `scripts/spike/clean.py` with the standard cleanup, the same code as `/cleanup` and the local test flow, so all three give the same pixels. `next dev` doesn't serve it.

It can also turn a raw picture of several people into one group sprite, which the site asks for with `GROUP_SPRITES=1` only. `finish(raw, people)` in `lib/finish.ts` says how many there are. For two to four the shape of the picture says which canvas: 144x96 pixels for a wide one, 96x96 for a square one, 96x136 for a tall one. `scripts/spike/clean_group.py` cleans every separate figure on its own and puts it back where it was drawn. People who touch are one figure. It finds the faces by their eyes. When a drawing has more rows or columns than the canvas, everybody shrinks alike, and no row or column that goes runs through a face it found, unless the canvas has no room for the faces.

A picture of five or more goes through `scripts/spike/clean_large.py`. The sprite has no fixed canvas: its size follows the number of people, up to 256x128 pixels for a picture wider than tall and 192x192 for any other, with nothing empty around them and at most 64 colors. Everybody is read as one scene, so nobody is placed on their own. The number comes from the drawing step and can be too low, so it sets the size and what counts as a speck, and whoever's eyes are found stays whatever it says. A cleanup that fails or takes over 30 seconds is replaced by a plain scaling down, so nearly every picture gives a sprite. `clean_large.py --self-test` checks it on generated groups of 5 to 100 people. `large_check.py --sweep` runs random groups with a wrong number of people, on several backgrounds, and fails when somebody is gone. `large_check.py --limits` measures the processor time and memory of the hardest pictures found. Both are in `.github/local-checks` and are skipped when the branch changes no file of the finish step.

To judge a result by eye, run the same step on a picture file, with `--people 3` for a picture of three:

```sh
uv run --managed-python --python 3.12 scripts/spike/finish.py --raw "<picture>" --type trainer --out "<folder outside this repo>"
```

It writes `sprite.png` and `scaled.png`, a copy of 1024 pixels square. It takes a PNG, JPEG or WebP of up to 2048 x 2048 pixels with no side over 2560, and the function up to 4.5 MB. `requirements.txt` holds the library versions for the function, and the self-test of `finish.py` fails when a script's header has others. That test also compares the sprites of a few drawn pictures with checksums in the file. After a wanted change to the cleanup, copy the new ones from its message.

## Sign-in

A guest signs in with a link sent to their email or with Google, and becomes a member. Nothing needs it, but it makes a guest's credits work in any browser. It gives no extra free sprites: those are counted by address on the network and by browser. [Better Auth](https://better-auth.com) does the work, set up in `lib/auth/auth.ts`, with its tables in `db/auth.sql`. `app/api/auth` opens only the endpoints the site uses. Of a person it keeps the email address and, for Google, the id of their account there.

The emailed link opens a page that names the account, and its button signs in. That works once, for 15 minutes. An address gets 5 emails a day, one visitor can ask for 20 and the whole site sends at most 80. Over a limit the page says the same as always, and the log says that nothing was sent. Without `RESEND_API_KEY` the dev server prints the link to its log instead:

```sh
RESEND_API_KEY= npm run dev
```

The email address in the menu at the top leads to `/account`: the member's credits and a button that deletes the account. A member's sprites are on the home page. They are those they started while signed in, free or paid, in any browser, and those that a browser made without an account before they signed in there (`claimSprites` in `lib/runs.ts`, at each sign-in). By an emailed link they move only in the browser that asked for the link. An account's sprites stay until they are deleted. A sprite that another member made in the same browser never moves.

Deleting (`lib/account.ts`) removes the member with their sessions, Google account and emailed links, in one transaction, and empties their runs and packs. A pack's bare row stays, because the same payment reported again would add its credits anew. It is refused when they have more credits than the confirmation named, or when another member has signed in since. A drawing that is still running keeps its cost and no picture. A payment that arrives later adds nothing, and nobody is refunded by it. Stripe and Resend keep their own records.

Google accepts the site's own address and `http://localhost:3000` only, so to try its button locally, run `PORT=3000 npm run dev`.

## Credits

A member sees the balance in the header. Its menu leads to `/coins`, which sells every pack, to a guest too. After paying it says how many came, and its key leads home. A payment that isn't confirmed yet is waited for on the home page for half an hour, without a photo. The tab keeps that wait in its session storage (`app/checkout-notes.ts`), so other checkouts and pages don't end it. `/pricing` shows what is free on one machine and what coins buy on a second one, from the numbers in `lib/pack.ts` and `lib/sprite-api.ts`, and sells the packs too. "How to use coins", on `/coins` and where the home page is out of coins, leads there. Its key to the free sprite is off only once this browser has used its own (`usedFreeSprite` in `lib/runs.ts`). The picture with buddies on it is a saved file (`app/pricing/customize.png`), so the page asks no other site for anything. A buyer from there comes back to `/coins`. While nothing is for sale both pages lead home. On the home page the coin slot shows ×0 once nothing is left. Pressing it, or the key that makes a sprite, turns the machine's keys into the packs, and a guest can buy one without signing in. With coins left, pressing the slot opens a dialog with the same packs. The chosen photo waits in the browser's session storage while Stripe's page is open (`lib/kept-photo.ts`), and back from paying it is in its spot again. No sprite is made until the key is pressed. Somebody else who signed in meanwhile doesn't get the photo. When the payment isn't confirmed by then, the page asks every four seconds for five minutes, and then every 30 seconds until the half hour is over. A drawing uses one when there is no free sprite for it. No balance is stored: a run's row holds the credit it was made with, and `lib/credits.ts` counts the ones that no run holds. The tables are in `db/credits.sql`.

A guest's credits belong to a random value in a cookie of their browser (`lib/guest.ts`). The database and Stripe get only its hash. The pack also keeps the address they paid with, and `claimPacks` moves it to the member who signs in with that address, at each sign-in. From then on it is the member's alone. The address goes when the pack is moved, refunded or used up.

A refund, of a part too, or a lost dispute takes back what is unspent of that pack. To undo that by hand, empty `refunded` on its row in `credit_purchases`. On a guest's pack that isn't claimed yet, also put the address they paid with back in `email`, in lower case, or no sign-in can claim it. Credits count only while `STRIPE_SECRET_KEY` is of the kind that sold them, so what a test card bought ends when the live key is set. On the deployed site it never counts.

The button opens a page of Stripe's, where Stripe is the seller of record and adds the sales tax ([Managed Payments](https://docs.stripe.com/payments/managed-payments)). Stripe gets the member's email address and id, or the hash for a guest's browser, and the page to come back to. Two ways lead from a payment to the credits: Stripe calls `app/api/stripe/webhook`, and the buyer comes back through `app/api/credits/return`. Whichever is first adds them, and the other adds nothing. A buyer who backs out comes back through that second route too.

### How far buyers get

`/counts` shows how many attempts to buy a pack got to each stage, in the last 7 days, the last 30 and ever, and the newest 50 attempts one by one. It answers only to the member whose address `OWNER_EMAIL` names. A guest is sent to sign in, and any other member gets a 404.

An attempt starts when the packs come out, by the key that makes a sprite or by the coin slot, which has a dialog for them while coins are left, or with a press on a pack after a checkout. A press on a pack on `/coins` or `/pricing` starts one too, and both count as the coins page. It ends with the sprite made for the photo that waited, and a guest's with the sign-in that moves the pack. The stages are in `lib/attempts.ts` and the table is `checkout_events` in `db/credits.sql`. Each stage counts once per attempt.

An attempt is a random number. The table holds no address, photo, account or id of Stripe's, and its constraint takes only the words listed there. Stripe gets the number with the checkout, because its webhook has to say which attempt was paid. When a guest's pack moves at sign-in, the server asks Stripe for the number again, so our own database stores no link from an attempt to a purchase.

The server notes a stage after its reply (`note`), so a purchase neither waits for that nor fails with it, and a note that is lost is only logged. The browser reports what the server can't see to `app/api/credits/stage`: the keys that came out, the press on a pack, and Back from Stripe's page. An ad blocker can stop those reports. The press comes with its start again, on the server too, so an attempt that got to a pack isn't without one. The checkout, the payment and the coins are the server's own notes. At most 10,000 reports of a start are noted in a day (`NOTES`), so that nobody can fill the table. What Stripe confirms is always noted.

The packs are in `lib/pack.ts`: 10 credits, 30 and 100, with what the page says each costs. What Stripe charges is the price that the pack's own setting names. To change one, make a new price in Stripe, set the pack's `STRIPE_PRICE_ID` setting to it and change the file. Unless all three settings are there, no pack is for sale, and a build for the site stops and names the missing one. When Stripe's price differs from the file's, that pack opens no checkout and the server logs both amounts. A checkout that is already open keeps the number it started with.

To buy a pack locally, let the [Stripe command line](https://docs.stripe.com/stripe-cli) pass the webhooks on. It needs the sandbox's key, and prints the signing secret to start the server with:

```sh
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,charge.refunded,charge.dispute.closed --forward-to "$(cat .dev-url)/api/stripe/webhook"
```

Then pay with the card 4242 4242 4242 4242, any later date and any code.

`npm run buy-pack` does a whole purchase by itself: it starts a dev server, compares the packs' prices with Stripe's, signs in there as a new member, buys a pack on `/coins` with the test card in a headless browser and prints the balance before and after. It also compares the stages that were counted with those it went through. It needs no Stripe command line, and refuses a key that isn't a test key. Its server has no `RESEND_API_KEY`, so it prints the sign-in links, and they don't count toward the 80 sign-in emails a day. A server started the usual way can have that key and would send a real email to a made-up address, so the command refuses to run beside one: stop it first. Before it starts it checks that the database and Stripe answer. When they don't, or the browser is missing, it exits with 2, "could not run". A member's purchase does the same when a pack has no price setting. It exits with 1 when the purchase itself fails or its server doesn't start, because the code can be why. When paying takes too long it prints what Stripe says of the checkout, and pays once more if that is still open and unpaid. When a run fails, it also prints the errors of its server, without addresses, keys and tokens. It uses the Chromium in Playwright's cache (`npx playwright-core install chromium`), or the browser that `SHOT_BROWSER` names.

`npm run buy-pack -- --guest` chooses a photo, buys 30 credits without an account, checks that nothing is made until the key is pressed, presses it, and waits for the sprite of the fake generator. Then it signs in with the address it paid with and checks that the other 29 credits moved. It also checks that a browser without cookies gets no checkout. Then a second browser buys as a guest and gets a refund, which takes the credits back, and backs out of another checkout. No webhook arrives here, so the script signs the one about the refund itself.

Each run deletes its own members, packs, sprites and stages from the dev database when it ends, also after a failure. `-- --keep` leaves them, to look at. `node scripts/clear-buy-pack.ts` says how many made-up members older runs left there, and deletes them with `--yes`.

`.github/local-checks` runs both on a pull request's head, in a copy of the commit with a server of its own, so the dev server here can keep running. A failed check is reported in a public comment, so it prints only our own messages without their values, and the kind and code of any other error (`scripts/public-lines.ts`). The full output, with secrets taken out, is in the file that `git rev-parse --git-path buy-pack.log` names. They take about two minutes, and are skipped when the branch changes no file that `scripts/buy-pack-check.ts` lists: payments, sign-in, cookies, their tables, the home page's way to a pack and the packages.

To turn it on for a site, switch on Managed Payments in Stripe's dashboard, add a webhook endpoint there for `https://<the site>/api/stripe/webhook` with those four events, set the five `STRIPE_` settings on the Vercel project and redeploy.

## Recordings of visits

[PostHog](https://posthog.com) records how visitors use the pages and counts visits, with where each came from (`docs/analytics.md`). `instrumentation-client.ts` starts it when the build has `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, and without the key loads and sends nothing. `lib/posthog.ts` says what leaves the browser: every picture is a blank box, everything typed is masked, and email addresses, the ids of sprite pages and the query of an address are taken out. Its ids stay in the page's memory, so nothing is stored in the browser and every page load counts as a new visitor. PostHog's own cookieless mode can't make recordings, so it isn't used. An event of the page keeps only the fields that `lib/posthog.ts` lists. It also sends clicks for heatmaps of three pages, how far these were scrolled, the page's errors with their words cleaned, and loading times.

PostHog also gets the stages of buying a pack (How far buyers get), for a funnel chart. `lib/posthog-stages.ts` sends each from the server, right after it is counted and only when it is, under the attempt's random number. A stage that starts on a page names the recording of that page, so a step of the funnel leads to it. An event holds what the row holds, and where the visit came from. That isn't in the table: Stripe keeps it with the checkout until the sale.

The server also tells it how each drawing ended, and when a limit is reached, a checkout doesn't open or a sign-in email isn't sent (`lib/health.ts`). `docs/analytics.md` lists these events.

What the browser sends goes through `app/relay` on the site's own address, which passes on no cookies and no IP address. The build leaves out PostHog's other features, so its dashboard can't turn on more than recordings and heatmaps. `lib/posthog.test.ts` runs the real recorder over the site's screens. After an update of `posthog-js`, also look at a real recording.

PostHog holds a recording back until the visitor moves the mouse, taps, scrolls or types, or until the page closes. So an open page that nobody touches shows up only once it is closed, and counts toward the plan's recordings too. Browsers that a script drives are left out.

To turn it on: in PostHog, turn on session recordings for the project, turn on discarding client IP data, and set the billing limit to $0. The second is for what the browser sends: PostHog fills in a missing IP address with that of the server that ran `app/relay`. What the server sends holds a made-up address of its own. For heatmaps, turn them on, choose "Only listed URLs" and list the full addresses of `/`, `/coins` and `/sign-in`. Page errors and loading times need no setting. Then set the key for Production on the Vercel project and redeploy.

## Support mail

Resend receives mail for the site's domain and calls `app/api/support-mail` for each message. The route checks Resend's signature, reads the message back and sends it on to the owner with its attachments. Replying goes to the sender. Mail to any other address on the domain is ignored. It forwards at most 20 messages in the 24 hours after the first, because sent and received mail share one Resend quota with the sign-in emails. A message over that limit is only in the Resend dashboard, and the log gives its id. When Resend won't send a message on, such as one with a program attached, the owner gets a short notice instead.

To turn it on:

1. In Resend, open the domain, turn on receiving, add the MX record it shows to the domain's DNS and press "I've added the record".
2. Under API Keys, create a key with full access. A sending-only key such as `RESEND_API_KEY` can't read received mail.
3. Under Webhooks, press "Add Webhook", enter `https://<the site>/api/support-mail`, choose only the event `email.received` and add it. The webhook's details page shows its signing secret.
4. Set the five settings the route needs (see Environment variables) for Production on the Vercel project, then redeploy.

## Test

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

`npm test` has one database connection, so it can't show that an index or a lock holds when requests come at the same moment. This does, with 20 connections to the dev database that `.env.local` names, in a schema of its own that it removes again. It takes 10 seconds and GitHub doesn't run it. `.github/local-checks` lists it, so it runs on a pull request's head before the merge. It exits with 2 when the database doesn't answer:

```sh
npm run at-once
```

A text that people see and that isn't approved yet goes into the code with the marker `TEXT_PENDING`, in the text or in a comment beside it. `npm test` fails while one is left in `app/` or `lib/`.

`npm test` fails when a word of the photo check's questions changes (`lib/check-questions.ts`), because made-up answers can't show how Jev reads the new words. `lib/photo-run.json` holds the hash of the words that the last photo run judged, with group sprites off and on, and the commit and date of that run. The run sends real photos with the new words and is started from outside this repo. After it, the coordinator updates the file, and nobody else does: the failed test shows the new hashes.

A change that relies on such an index or lock adds its check to `scripts/at-once.check.ts`.

A step on GitHub prints "this merge changes the production schema" when a file in `db/` changes, says when `scripts/migrate.mjs` or `vercel.json` does, and names each setting that the code reads and main's doesn't (`scripts/merge-notice.ts`). It never fails.

On GitHub the run also fails when one test file takes over 60 seconds, even with every test green (`vitest.config.ts`). On our machines it only names the files that take over 25 seconds.

`npm run screens` compares the look with main. It starts a dev server for this folder and one for main, takes a picture of every state of `/screens` at five sizes by day and at night, and exits 1 when a pixel differs, or a file that the finished sprite's keys save. The states that show a sprite are compared once more with each group sprite of `/screens`, at 390 and 1280 px. It takes about six minutes, needs no `.env.local` and is in `.github/local-checks` too. `npm run screens -- done sprite` compares only those states, and `done/wide` one of them with one group sprite, also in the list below. A state or group sprite that only the branch has is taken twice instead, the second time a little later, and the run exits 1 when the two differ: it doesn't hold still, and would fail other branches at random after the merge. A pull request that changes a look on purpose names the states in `scripts/screens-may-differ.txt`, and the rest is still compared. After that, `npm run screens -- --since <commit>` shows what changed since a commit of the branch, with nothing skipped. The pictures that differ are in `.screens/`, which git ignores: this repo is public, so don't commit them. It uses the same Chromium as `npm run buy-pack`. `.github/look-shots` takes the same pictures of one commit.

The same run reads the texts of every state in this folder. It exits 1 when one lies over a button or another text, or when a state shows no text beside the site's name and the headline. What is so on purpose is listed in `scripts/screens.ts`, as `ON_PURPOSE` and `WORDLESS`.

It is skipped when the branch changes no file that a run reads, such as only documents, tests or Python. A pass is noted in the git folder. The next `npm run screens` relies on it, and prints its commit, when nothing that a run reads has changed since, here or on main. `-- --always` runs it anyway.

The white outline around the examples on the home page's machine has to be one art pixel wide on every side. A comparison with main can't tell when main is wrong, so this measures it in headless browsers at 1x, 1.5x, 2x and 3x, on the dev server that `.dev-url` names or on one of its own. `.github/local-checks` lists it too. It takes a few seconds and is skipped when the branch changes no CSS or outline file. `-- --always` runs it anyway:

```sh
npm run outline
```

A chosen photo has to stay inside the line round it. `npm run photo-clip` shows a red and a cyan photo on `/screens` in headless Chromium and WebKit, both from Playwright's cache, at 1280 px 1x and 2x and 390 px 2x. It exits 1 when some of the photo shows outside the line. `.github/local-checks` lists it too, and it is skipped when the branch changes no CSS or photo file. `-- --always` runs it anyway.

The site's name over a finished sprite is small only in a window where the full one would make the picture smaller. `npm run name-fit` finds that height at nine widths, in headless Chromium and WebKit, and exits 1 when the name changes at another one. `.github/local-checks` names it.

The sprite's way to the finished screen may not end in a jump, and leaving that screen may raise no error. The pictures of `npm run screens` show no motion, so `npm run arrive` plays the arrival on `/screens` in headless Chromium in three windows and exits 1 when the picture, the save key, the site's name or the machine's sign moves more than `MOST_STEP` pixels in one frame near the end of the travel or after it. Then it leaves the finished screen at rest, during the arrival and during a jiggle. A page error in either part exits 1 too. A play with too much time between two frames is repeated, and after five of those it exits 2. It takes about half a minute, is in `.github/local-checks` and is skipped when the branch changes no file that moves the finished screen. `-- --always` runs it anyway.

From page to page the one machine moves. `docs/ways.md` lists every state it can stand in and every way between two of them, made from `app/machine/states.ts`. A new page or step has to be added there, or `npm test` or the type check fails. `npm run ways` looks at each frame of the ways between pages. It goes round the site in headless Chromium and WebKit, at 390 and 1000 pixels wide, with one sprite in the box and with twelve. It exits 1 when something jumps, lies over something else, fades, goes askew, comes within 8 pixels of the machine's border, when the name or the box doesn't keep its distance to the machine, or when something is left halfway at the end. The made-up sprites are rows in the dev database, which it takes away at the end. It takes under a minute, is in `.github/local-checks` and is skipped when the branch changes no file that moves the machine. `-- --always` runs it anyway, and `WAYS_ALL=1` names the good ways too, and in a terminal shows an error that stopped it in full.

A large group's sprite has to fit where it is shown. `npm run sprite-fit` opens every state of `/screens` with a sprite, in four large shapes, at eight widths and at 1x, 2x and 3x. It exits 1 when a sprite leaves its box, its pixels aren't square or are a fraction of a screen pixel without smoothing, or the page scrolls sideways, and 2 when a page didn't open, twice. It takes about half a minute, is in `.github/local-checks` and is skipped when the branch changes no file that sizes a sprite. `-- --always` runs it anyway.

A finished picture is saved as a PNG and as a vector, and the two have to look the same. `npm run vector` opens four arrangements with buddies on `/screens` in headless Chromium and WebKit, saves both files in three shapes on three scenes, and draws the vector as large as the PNG. It exits 1 when a pixel differs, and 2 when a page didn't open, twice. It takes about half a minute, is in `.github/local-checks` and is skipped when the branch changes no file that makes either one. `-- --always` runs it anyway.

`npm test` also fails when a style sheet sets `--art`, the size of a sprite's pixel, to a fraction without `round()` or a rule for the screen's resolution. The one exception is listed in `app/lineup/art-size.test.ts`.

GitHub runs the first four on every pull request that isn't a draft, then starts the built site and checks that the home page is marked noindex and, without its settings, stays closed, and that the Match tab asks for the code. Last, `npm run exit-size` leaves the home page at once and fails when the recording of that visit is over 60,000 bytes or the browser refuses it. A browser takes at most 65,536 bytes from a page that closes, and most of the recording is the site's CSS. To run it here, build with a made-up `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, start the site and give the address: `npm run exit-size -- http://localhost:3000`. It also checks the pull request's title against the commit convention, [Conventional Commits](https://www.conventionalcommits.org), because a squash merge puts the title on main. A git hook checks local commits.

## Deploy

Vercel deploys every push to main to https://trainer-sprite.vercel.app. Pull requests get no preview deployment. The build first runs `scripts/price-settings.ts`, which stops it when `STRIPE_SECRET_KEY` is set and a pack has no price setting, so the site keeps its last deployment. Then it runs `npm run migrate`, which runs `db/match.sql`, `db/auth.sql` and `db/credits.sql`. They create any missing table, column or index.

After a production deployment, `.github/workflows/live.yml` runs `scripts/live-check.ts` against https://spritebooth.com. It fails when the deployment isn't of the newest commit on main, when no script of the home page has the PostHog key, or when `app/relay` doesn't answer with the recorder's settings. Two merges in quick succession can fail the first one's run. It makes no recording. It runs only while "deployment_status Events" is on in the Vercel project's Git settings.

## Environment variables

The Match tab needs the first three. The home page needs the first six without `MATCH_ACCESS_CODE`. Both say so without them. A change that starts reading a variable adds its name here, never its value.

| Name | Used by |
| --- | --- |
| `DATABASE_URL` | The home page, the Match tab, sign-in, credits, `npm run migrate`, the `scripts/load-*.py` scripts and `scripts/tag-sprites.ts`. Development and Preview point at the Neon branch `dev`. |
| `MATCH_ACCESS_CODE` | Opens the Match tab, and nothing else. Changing it locks everyone out of that tab until they enter the new one. |
| `TYPESAFE_API_KEY` | The calls to TypeSafe's Jev, which cost money. It also keys the hashes in `lib/access.ts`, and the keys that let the site call `api/draw.py` and `api/finish.py`, so a new value changes that too. Buying a pack counts the buyer's address with it, so without it none is for sale. Redeploy after changing it. |
| `AI_GATEWAY_TOKEN` | `lib/moderation.ts`, which asks whether a photo is safe, `api/draw.py`, `scripts/spike/generate.py` and `one_sprite.py`. Each run spends money. Setting it for Production turns the home page's sprites on. The dev server falls back to `VERCEL_OIDC_TOKEN`, which `vercel env run` sets. The photo's safety check goes to OpenAI on the gateway's own account. A Vercel team with "No Fallback to Vercel Keys" on has to add an OpenAI key of its own to the gateway, or no photo passes the check and nothing is drawn. |
| `PHOTO_FINGERPRINT_SECRET` | The keyed fingerprint of a photo, in `lib/fingerprint.ts`, and the seal on the answer of its check. At least 32 random characters. A new value makes the site forget which photos it has drawn and checked, and nothing else. |
| `CRON_SECRET` | The daily job that deletes expired sprites and sign-in rows. Vercel sends it along by itself. Without it the job refuses every call. Production only. |
| `DAILY_BUDGET_USD` | The most free sprites may cost per UTC day, in dollars. 2 when it isn't set, and 0 stops them. |
| `DAILY_CHECKS` | How many photos may be checked in a day, for the whole site. 40,000 when it isn't set. 0 stops all checks, and then only a photo checked in the last 24 hours can still become a sprite. |
| `GROUP_SPRITES` | `1` turns group sprites on: one sprite of everybody in a photo, the photo check's other rules and the texts that go with them, also on the terms and privacy pages (`lib/groups.ts`). On the day you switch it on, put that day's date on both pages (the two `on` dates in `app/policy-dates.ts`). Anything else is off. Leave it unset in Production until issue #178. |
| `SPRITE_FAKE` | The home page's fake generator and check, on the dev server only. |
| `CHECK_FAKE` | With `SPRITE_FAKE`: what the fake check finds. |
| `PAIRS_FOLDER` | The people in the row and on the `/screens` page, on the dev server only (see Screens). |
| `SPIN_FOLDER` | The pairs of `/screens?state=spin`, on the dev server only (see Screens). |
| `PHONE_HOST` | For `/screens` and the row: this computer's name on a private network, to open the dev server from a phone. Goes in `.env.local` or the command only. |
| `SPRITE_FOLDER` | Turns on generating from the Match tab and the `/cleanup` page, on the dev server only. Never set it on the Vercel project. |
| `SPRITE_FAKE_PICTURE` | With `SPRITE_FOLDER`: a picture file to answer with instead of calling a hosted model. The local model isn't asked then. Use a throwaway sprite folder, because the results are saved like real ones. |
| `LOCAL_SPRITE_COMMAND` | With `SPRITE_FOLDER`: the path of the command that has the PC draw with the local model. Goes in `.env.local` only. |
| `BETTER_AUTH_SECRET` | Signs the sign-in cookies and keys the hashes that count sign-in emails. At least 32 random characters. A new value signs everybody out. Sign-in is hidden until this, `DATABASE_URL` and `BETTER_AUTH_URL` are set, and in production `RESEND_API_KEY` too. With that key it also needs `EMAIL_FROM`. |
| `BETTER_AUTH_URL` | The address that sign-in links, Google and Stripe lead back to. Signing in works on this address only. `npm run dev` sets it to the server's own. |
| `RESEND_API_KEY` | Sends the sign-in emails. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. The button shows only with both. |
| `STRIPE_SECRET_KEY` | Opens checkouts and looks them up, and decides whether test or live credits count. Production has the live one. On the deployed site a test key sells nothing (`docs/spend-paths.md`). The button to buy credits shows only with this, the next four and `TYPESAFE_API_KEY`. |
| `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_30`, `STRIPE_PRICE_ID_100` | The Stripe prices of the packs of 10, 30 and 100 credits. Their products need a tax code that Managed Payments takes. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret of the webhook endpoint, which starts with `whsec_`. |
| `CREATURE_SOURCE` | The buddies in the picture editor. Up to four addresses with a space between them, in this order: the list of creatures, their pictures, their pictures in the other color, and the icon on the key that adds one. The pictures have `{id}` in place of a creature's number. The last two can be left out. The addresses go to every visitor's browser. Without it there are no buddies. |
| `OWNER_EMAIL` | `/counts`: the address that the site's owner signs in with. Private, so mark it sensitive in Vercel. Without it the page answers to nobody. |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | Turns PostHog on (see Recordings of visits), for recordings and what the server sends. The project key, which starts with `phc_` and is public: it goes into the page at build time. Without it nothing is sent. Set it for Production only. |
| `SHOT_BROWSER` | `npm run buy-pack`, `npm run outline`, `npm run sprite-fit`, `npm run photo-clip`, `npm run name-fit`, `npm run arrive`, `npm run vector` and `npm run exit-size`: a Chromium to use instead of the one in Playwright's cache. Optional. |
| `PORT` | `npm run dev`: the port to use instead of a free one. |
| `RESEND_RECEIVING_API_KEY` | `app/api/support-mail`, to read and forward mail. A Resend key with full access. The route answers 503 until this and the next four are set. |
| `RESEND_WEBHOOK_SECRET` | `app/api/support-mail`: the webhook's signing secret, which starts with `whsec_`. |
| `SUPPORT_EMAIL` | `app/api/support-mail`: the public support address. Only mail to it is forwarded. |
| `SUPPORT_FORWARD_TO` | `app/api/support-mail`: where support mail goes. Private, so mark it sensitive in Vercel. Never the support address itself, which would loop. |
| `EMAIL_FROM` | The sender of the sign-in emails and of forwarded support mail, on a domain verified in Resend. |
| `ORCA_ROOT_PATH` | `scripts/worktree-setup.sh`, set by Orca: the main checkout's path. Optional. |
| `VERCEL_PROJECT_PRODUCTION_URL` | The address of the functions in `api/`. Vercel sets it while the project exposes its system environment variables. Without it the home page says that sprites aren't available. |
| `VERCEL_OIDC_TOKEN` | Nothing. The Vercel CLI writes it to `.env.local`. |

Local values go in `.env.local`, which git ignores.
