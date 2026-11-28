# Ba's Recipes

A small web app for keeping the dishes Ba taught us. You add a recipe in three steps (dish name, ingredients, steps), everything saves as you type, and you can close the tab and pick up later on any device.

It runs entirely on Cloudflare's free plan: one Worker serves both the app and its JSON API, and the recipes live in a D1 (SQLite) database.

## How it fits together

| Part | Where | Notes |
| --- | --- | --- |
| Front end | `src/app` | React + TypeScript, built by Vite into `dist/`, served as static assets |
| API | `src/worker` | One Worker, routes under `/api/*` |
| Shared code | `src/shared` | Validation limits, accent folding, row positions, export format |
| Database | `migrations/` | D1 schema, applied with `wrangler d1 migrations apply` |
| Tests | `test/unit`, `test/integration` | Vitest; integration tests run the real Worker against a local D1 |

Static files are served straight from Cloudflare's asset storage, which is free and unlimited. Only `/api/*` requests run the Worker (`assets.run_worker_first` in `wrangler.jsonc`), so the daily request quota is only spent on saves and loads. A daily Cron Trigger permanently removes recipes that have been in Recently deleted for more than 30 days and clears expired sign-ins.

## Requirements

- Node.js 20 or newer and npm
- A free Cloudflare account (only for deploying; local development needs no account)

## Setup

```sh
npm install
cp .dev.vars.example .dev.vars    # local-only passphrase, never committed
npm run db:migrate:local         # creates the local D1 database
```

`.dev.vars` holds the passphrase used by `wrangler dev`. It is in `.gitignore`; keep it that way.

## Local development

There are two ways to run it.

**Like production (one server):**

```sh
npm run preview    # builds the front end, then runs `wrangler dev` on http://localhost:8787
```

**With hot reload while working on the front end:** run these in two terminals.

```sh
npx wrangler dev   # API on http://localhost:8787
npm run dev        # app on http://localhost:5173, forwards /api to port 8787
```

Sign in with the passphrase from `.dev.vars`. The sign-in cookie is marked `Secure`; Chrome, Edge and Firefox accept that on `localhost`, but Safari does not, so use one of those for local testing.

## Checks

```sh
npm run typecheck          # TypeScript strict mode, all projects
npm run lint               # ESLint
npm run test:unit          # pure logic: validation, accent folding, positions, save queue, cookies
npm run test:integration   # every API route against a local D1
npm run build              # production build into dist/
npm run check              # all of the above
```

See [TESTING.md](TESTING.md) for how each acceptance test in the requirements is covered and which ones still need a phone.

## Deploy

One-time setup:

```sh
npx wrangler login
npx wrangler d1 create ba-recipes
```

Copy the `database_id` that `d1 create` prints into `wrangler.jsonc`, replacing the placeholder of zeros. Then set the passphrase as a secret:

```sh
npx wrangler secret put PASSPHRASE
```

Use at least four random words (for example from a Diceware list). The Worker refuses to sign anyone in if the secret is missing or shorter than 16 characters.

Each deploy:

```sh
npm run deploy    # runs every check, applies new migrations to the remote database, then deploys
```

The app is then live at `https://ba-recipes.<your-subdomain>.workers.dev`. Open it on the phone, sign in once, and use "Add to Home Screen" so it opens like an app.

### Migrations

Schema changes go in a new numbered file in `migrations/`. Apply with `npm run db:migrate:local` while developing; `npm run deploy` applies them to the remote database before the new code goes live.

## Backup

There are three layers, from most to least automatic:

1. **D1 Time Travel.** Cloudflare keeps a 7-day history of the database on the free plan. Nothing to set up.
2. **Monthly database export (Roe).** Run this once a month and keep the file somewhere private:

   ```sh
   npm run db:backup    # writes backups/ba-recipes-YYYY-MM-DD.sql (the backups folder is ignored by git)
   ```

3. **In-app copy.** "Save a copy of all recipes" on the home screen downloads every recipe as a data file (JSON) and as a printable page, so the recipes never depend on this website.

## Restore

**Undo a recent mistake (within 7 days):** pick a time before the mistake and restore to it.

```sh
npx wrangler d1 time-travel info ba-recipes
npx wrangler d1 time-travel restore ba-recipes --timestamp=2026-12-24T09:00:00Z
```

**From a monthly `.sql` export:** create a fresh, empty database, load the file into it, and point `wrangler.jsonc` at the new `database_id`. The export already contains the schema, so do not apply migrations first.

```sh
npx wrangler d1 create ba-recipes-restored
npx wrangler d1 execute ba-recipes-restored --remote --file backups/ba-recipes-2026-12-01.sql
```

**From an in-app data copy (JSON):** turn it into SQL, then load it into a database that has the schema but no recipes.

```sh
npm run restore:sql -- ba-recipes-2026-12-01.json > restore.sql
npx wrangler d1 create ba-recipes-restored
npx wrangler d1 migrations apply ba-recipes-restored --remote
npx wrangler d1 execute ba-recipes-restored --remote --file restore.sql
```

To try a restore without touching anything real, use `--local` instead of `--remote`.

## Changing the passphrase

```sh
npx wrangler secret put PASSPHRASE
```

The change takes effect immediately and signs out every device, because session cookies are signed with a key derived from the passphrase. Sign in again on each phone or computer with the new one. Any sign-in lockouts also reset.

## Security notes

- Every `/api/*` route except sign-in rejects requests without a valid session before touching the database. Forged cookies are rejected by a signature check alone.
- Only a SHA-256 hash of each session token is stored. Client IP addresses are stored only as keyed hashes, for the sign-in rate limit (5 failures in 15 minutes, then a 15-minute lockout).
- Changes must come from the app's own origin and be sent as JSON, which blocks cross-site forms.
- All SQL uses prepared statements. Recipe text is rendered as text only, under a `Content-Security-Policy` of `default-src 'self'`.
- Logs record the route template, method, status and duration only, never recipe text or tokens.

## Decisions and defaults

The requirements left four questions open. Until they are answered, the app uses these defaults:

| Question | Default in v1.0 | To change it |
| --- | --- | --- |
| Q1. "Ba" or "Bà" in the title | "Ba's Recipes", as written in the requirements | Edit `APP_TITLE` in `src/shared/config.ts`, plus the title in `index.html` and `public/manifest.webmanifest` |
| Q2. Phone or computer | Designed for a phone first (375 px wide), and works on tablets and computers | Nothing needed |
| Q3. Family view-only access | Not included | Would be FR-13, a read-only share link |
| Q4. Photos | Not included | Would be FR-14 |

The dedication line and welcome text are also in `src/shared/config.ts`.

Other choices worth knowing:

- **Offline saving.** Edits are kept in the browser's IndexedDB and sent in order when the connection returns; the service worker only caches the app itself. Background Sync would have let a closed tab finish sending, but Safari does not support it, so the queue lives in the page and drains the next time the app is open.
- **Recipe note length.** The requirements set limits for every field except the short note; it is capped at 500 characters.
- **Two devices at once.** The open recipe checks for changes from other devices every 15 seconds (and whenever the tab comes back into view) and reloads with "Updated on another device" if it finds any.
- **Empty rows** are removed when a recipe is finished, as the requirements say. An ingredient with an amount but no name is kept and flagged in the editor.
