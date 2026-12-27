# trainer-sprite

A web tool that turns a photo of a person into a pixel trainer sprite. The site is a placeholder page for now, and search engines are told not to index it. The plan is in [issue #1](https://github.com/gsajith/trainer-sprite/issues/1), the terms are in `GLOSSARY.md` and the decisions are in `docs/adr/`.

## Run

Needs Node 24.

```sh
npm ci
npm run dev
```

`npm run dev` picks a free port and writes the site's address to `.dev-url`. The file goes when the server stops. Only this machine can reach the server. Next.js refuses a second server in the same folder.

In a new git worktree, run `bash scripts/worktree-setup.sh` instead. It links the env files from the main checkout, installs, and starts the dev server in the background, logging to `.dev-server.log`. The server stops when the worktree is removed. Orca runs the script for every worktree it creates.

## Test

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

GitHub runs all four on every pull request that isn't a draft, then checks that the built page is marked noindex. It also checks the pull request's title against the commit convention, [Conventional Commits](https://www.conventionalcommits.org), because a squash merge puts the title on main. A git hook checks local commits.

## Deploy

Vercel deploys every push to main to https://trainer-sprite.vercel.app. Pull requests get no preview deployment.

## Environment variables

The site reads none yet. A change that starts reading one adds its name here, never its value.

| Name | Used by |
| --- | --- |
| `AI_GATEWAY_TOKEN` | `scripts/spike/generate.py`, passed on the command line. Each run spends money. |
| `ORCA_ROOT_PATH` | `scripts/worktree-setup.sh`, set by Orca: the main checkout's path. Optional. |
| `VERCEL_OIDC_TOKEN` | Nothing. The Vercel CLI writes it to `.env.local`. |

Local values go in `.env.local`, which git ignores.
