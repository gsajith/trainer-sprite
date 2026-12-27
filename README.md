# trainer-sprite

A web tool that turns a photo of a person into a pixel trainer sprite. The public site is a placeholder page for now, and search engines are told not to index it. The plan is in [issue #1](https://github.com/gsajith/trainer-sprite/issues/1), the terms are in `GLOSSARY.md` and the decisions are in `docs/adr/`.

## Run

Needs Node 24.

```sh
npm ci
npm run dev
```

`npm run dev` picks a free port and writes the site's address to `.dev-url`. The file goes when the server stops. Only this machine can reach the server. Next.js refuses a second server in the same folder.

In a new git worktree, run `bash scripts/worktree-setup.sh` instead. It links the env files from the main checkout, installs, and starts the dev server in the background, logging to `.dev-server.log`. The server stops when the worktree is removed. Orca runs the script for every worktree it creates.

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

The kept list is a text file with one sprite number per line, and the matcher picks from those only. To pick from all of them, load again without the list. A running server keeps the sprites it has read, so restart it, or redeploy, after a load.

## Test

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

GitHub runs all four on every pull request that isn't a draft, then checks that the built page is marked noindex. It also checks the pull request's title against the commit convention, [Conventional Commits](https://www.conventionalcommits.org), because a squash merge puts the title on main. A git hook checks local commits.

## Deploy

Vercel deploys every push to main to https://trainer-sprite.vercel.app. Pull requests get no preview deployment. The build first runs `npm run migrate`, which creates any missing table in `db/match.sql`.

## Environment variables

The site needs the first three for the Match tab, and says it isn't set up without them. A change that starts reading a variable adds its name here, never its value.

| Name | Used by |
| --- | --- |
| `DATABASE_URL` | The Match tab, `npm run migrate`, `scripts/load-reference-sprites.py` and `scripts/tag-sprites.ts`. Development and Preview point at the Neon branch `dev`. |
| `MATCH_ACCESS_CODE` | Opens the Match tab. Changing it locks everyone out until they enter the new one. |
| `TYPESAFE_API_KEY` | The Match tab's calls to TypeSafe's Jev, which cost money. It also keys the hashes in `lib/access.ts`. |
| `AI_GATEWAY_TOKEN` | `scripts/spike/generate.py`, passed on the command line. Each run spends money. |
| `ORCA_ROOT_PATH` | `scripts/worktree-setup.sh`, set by Orca: the main checkout's path. Optional. |
| `VERCEL_OIDC_TOKEN` | Nothing. The Vercel CLI writes it to `.env.local`. |

Local values go in `.env.local`, which git ignores.
