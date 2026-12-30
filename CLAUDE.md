# Northbound Studio site (northbound-dev.com)

Static site with no build step, plus server functions in `api/`. Uses bun.
Read `README.md` for the architecture, the act contract and the measuring rules.

## Public by default

- The GitHub repo is public.
- Vercel serves the repo root (`vercel.json`, `outputDirectory: "."`). A new file
  is online unless `.vercelignore` lists it.

## Run

- `bun run serve`: static files on :8099.
- `bun run dev`: static files and `api/` on :8097. Without `STRIPE_SECRET_KEY`,
  Stripe and email are faked (RDAP lookups still go out).

## Test

- `bun run test:unit`: the files are listed by name in `package.json`, so add a
  new unit test there.
- `bun run test`: Playwright, one worker.
- `bun run test:fast`: budget spec only.

## Deploy

- `bun run ship` is the only production deploy. It needs `main`, a clean tree and
  in sync with `origin/main`. A plain `vercel --prod` is refused.

## Rules

- No result, metric or client name that did not happen (see README).
- Never hand-edit `data/perf-budget.json`; `bun run perf:emit` writes it.
