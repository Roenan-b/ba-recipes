# Ba's Recipes

A small web app for keeping the dishes Ba taught us. You add a recipe in three steps (dish name, ingredients, steps), everything saves as you type, and you can close the tab and pick up later on any device.

Each person has their own recipe book: when Madison signs in she sees and saves only her recipes. Anyone can turn their recipes into a print-ready PDF book (title page, contents, page numbers) to upload to a printing service.

It runs entirely on Cloudflare's free plan: one Worker serves both the app and its JSON API, and the recipes live in a D1 (SQLite) database.

## How it fits together

| Part | Where | Notes |
| --- | --- | --- |
| Front end | `src/app` | React + TypeScript, built by Vite into `dist/`, served as static assets |
| API | `src/worker` | One Worker, routes under `/api/*` |
| Shared code | `src/shared` | Validation limits, accent folding, row positions, export format |
| Database | `migrations/` | D1 schema, applied with `wrangler d1 migrations apply` |
| Tests | `test/unit`, `test/integration` | Vitest; integration tests run the real Worker against a local D1 |

Static files are served straight from Cloudflare's asset storage, which is free and unlimited. Only `/api/*` requests run the Worker (`assets.run_worker_first` in `wrangler.jsonc`), so the daily request quota is only spent on saves and loads. A daily Cron Trigger permanently removes recipes that have been in Recently deleted for more than 30 days and clears expired sign-ins and sign-in links.

### Staying on the free plan

| Limit on the Workers Free plan | How the app stays inside it |
| --- | --- |
| 100,000 Worker requests a day | Only `/api/*` runs the Worker. A family typing recipes uses a few thousand at most. |
| 10 ms CPU per request | Link sign-in is one SHA-256 hash and two queries. The PDF is made in the browser, not in the Worker. |
| D1: 5 GB storage, 5 million rows read and 100,000 written a day | Recipes are text; every query is indexed by person. |
| Static assets | Free and unmetered, including the 540 KB of book fonts and the PDF code. |

The app uses only Workers, static assets, D1 and one Cron Trigger, all included in the free plan.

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

Sign in with the passphrase from `.dev.vars` (that signs you in as the owner). The sign-in cookie is marked `Secure`; Chrome, Edge and Firefox accept that on `localhost`, but Safari does not, so use one of those for local testing.

## Checks

```sh
npm run typecheck          # TypeScript strict mode, all projects
npm run lint               # ESLint
npm run test:unit          # pure logic: validation, accent folding, positions, save queue, cookies, the PDF book
npm run test:integration   # every API route against a local D1, including who can see whose recipes
npm run build              # production build into dist/
npm run build:demo         # the GitHub Pages demo into dist-demo/ (see below)
npm run check              # all of the above
```

See [TESTING.md](TESTING.md) for how each acceptance test in the requirements is covered and which ones still need a phone.

## About page

**About Ba's Recipes** (at `/about`, linked from the sign-in screen and the bottom of the recipe list) says who the app is for. Anyone can open it, signed in or not. Its text is in `src/app/screens/About.tsx`.

Photos are grouped under Da Nang, Hoi An, Ha Long Bay (near Hanoi) and Tết, in the order set by `GROUPS` in `src/app/about/photos.ts`. To add one, put the picture in `src/app/about/photos/` (a JPEG about 1200 pixels wide and under 300 KB loads quickly on a phone) and list it in `photos.ts` with its group, a short description and its pixel size. A group with no photos is not shown. The repository is public, so remove location and camera data from a photo before adding it (the photos here were re-encoded with none), and a photo that isn't your own needs a license that allows reuse, with its photographer and license in `credit`.

## Try it on a phone: the GitHub Pages demo

The demo is a copy of the app that needs no Cloudflare account. It runs the real Worker code inside the page, on a SQLite database kept in the phone's browser (sql.js), so sign-in, the three-step entry, autosave, People, sign-in links and the PDF book all behave as in the real app. It is for trying things out, not for keeping recipes:

- Recipes stay in that one browser. Nothing is sent anywhere, and clearing the browser's data deletes them.
- The owner passphrase is shown on screen (`try the demo now`), because the demo is public.
- A dark bar at the top says it is a demo. **Open as Madison** makes a one-time link for Madison and opens it, as if she had tapped the link you sent her. **Start over** deletes everything and brings back the two sample recipes.
- There is no offline mode or service worker in the demo.

`npm run build:demo` builds it into `dist-demo/` for the address `https://roenan-b.github.io/ba-recipes/`. The workflow in `.github/workflows/pages.yml` runs the unit tests, builds it and publishes it on every push to `main`.

To turn it on, once: open the repository on GitHub, go to **Settings > Pages**, and under **Build and deployment** set **Source** to **GitHub Actions**. Then open **Actions > Demo on GitHub Pages > Run workflow**. GitHub only offers Pages for a private repository on a paid plan (GitHub Pro or above); on the free plan the repository has to be public first. Either way, the published demo site itself is public. It holds no real recipes and no secrets.

The real build (`npm run build`) does not include any of the demo code.

## Deploy

### First deploy (new Cloudflare account)

```sh
npx wrangler login
npx wrangler d1 create ba-recipes
```

Copy the `database_id` that `d1 create` prints into `wrangler.jsonc`, replacing the placeholder of zeros. Then set the owner passphrase as a secret:

```sh
npx wrangler secret put PASSPHRASE
```

Use at least four random words (for example from a Diceware list). The Worker refuses to sign anyone in if the secret is missing or shorter than 16 characters.

```sh
npm run deploy    # runs every check, applies migrations to the remote database, then deploys
```

The app is then live at `https://ba-recipes.<your-subdomain>.workers.dev`.

### Updating a database that already has v1.0

If v1.0 was already deployed, the same command upgrades it:

```sh
git pull
npm install
npm run deploy
```

`npm run deploy` applies `migrations/0002_people.sql` before the new code goes live. That migration:

- creates the people table with one owner, "Roe" (id 1), and gives every existing recipe to the owner;
- replaces the sessions table, so every phone and computer has to sign in once more;
- adds the sign-in links table.

Take a backup first if there are real recipes in it: `npm run db:backup`.

### After deploying: give Madison her own book

1. On your phone or computer, open the app and sign in with the passphrase. You are signed in as the owner.
2. On the home screen, tap **People and sign-in links** at the bottom.
3. Type "Madison" under **Add a person** and tap **Add and make a sign-in link**.
4. Tap **Copy link** (or **Share...** on a phone) and send it to Madison by text or email.

The link works once and stops working after 7 days. If she doesn't use it in time, or wants it on a second phone, tap **Make a new link** next to her name. To rename the owner from "Roe", tap **Rename** next to your own name.

### What Madison taps

1. She opens the link you sent. The app signs her in and shows her own, empty recipe book. She never needs a password.
2. On her phone she can use "Add to Home Screen" so it opens like an app.
3. **Add a recipe**, three steps, saves as she types, as before.
4. To use it on another phone or computer: **Use on another phone or computer** at the bottom of the home screen, **Make a sign-in link**, send it to herself, open it on the other device.
5. To make the book: **Make a printed book (PDF)** on the home screen. She can change the title and the line under it, choose whether to include unfinished recipes, and tap **Download the book (PDF)**. The file lands in her Downloads, ready to upload to a printing service.

If she loses a phone, sign in as the owner, open **People and sign-in links** and tap **Sign out everywhere** next to her name. Her recipes stay; she needs a new link to get back in.

### Migrations

Schema changes go in a new numbered file in `migrations/`. Apply with `npm run db:migrate:local` while developing; `npm run deploy` applies them to the remote database before the new code goes live.

## Backup

There are three layers, from most to least automatic:

1. **D1 Time Travel.** Cloudflare keeps a 7-day history of the database on the free plan. Nothing to set up.
2. **Monthly database export (Roe).** Run this once a month and keep the file somewhere private:

   ```sh
   npm run db:backup    # writes backups/ba-recipes-YYYY-MM-DD.sql (the backups folder is ignored by git)
   ```

3. **In-app copy.** "Save a copy of all recipes" on the home screen downloads the signed-in person's recipes as a data file (JSON) and as a printable page, so the recipes never depend on this website. Each person saves their own copy.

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

**From an in-app data copy (JSON):** turn it into SQL for the person it belongs to, then load it into a database that has the schema but none of those recipes. `--person` is the person's number (1 is the owner; others are numbered in the order they were added, and the People screen lists them in that order). It defaults to 1.

```sh
npm run restore:sql -- ba-recipes-2026-12-01.json --person 2 > restore.sql
npx wrangler d1 create ba-recipes-restored
npx wrangler d1 migrations apply ba-recipes-restored --remote
npx wrangler d1 execute ba-recipes-restored --remote --file restore.sql
```

To try a restore without touching anything real, use `--local` instead of `--remote`.

## Printed book

"Make a printed book (PDF)" builds the PDF in the browser with [pdf-lib](https://pdf-lib.js.org/), so making it costs the Worker nothing. The code and fonts load only when that screen is used.

| | |
| --- | --- |
| Trim size | **US Letter, 8.5 x 11 in** (612 x 792 pt), portrait, no bleed |
| Margins | 1 in on the inside (spine) edge, 0.75 in outside and top, 1 in at the bottom; inside and outside swap on left and right pages |
| Fonts | Lora Regular, Italic, SemiBold and Bold, embedded whole (not subset), with every Vietnamese letter |
| Colour | Black and grey only, so it prints as a black-and-white interior |
| Pages | 1 title page, 2 back of the title (print date), 3 onward contents with dot leaders and page numbers, then each recipe starting on a new page. A recipe that runs over carries "(continued)" at the top. Page numbers sit in the outside bottom corner from page 3. A blank page is added at the end if needed, so the count is even. |
| Order | Finished recipes A to Z (Vietnamese order), then unfinished ones under "Not finished yet" if included |

Characters the font cannot draw, such as emoji, are left out rather than printed as empty boxes.

Before uploading to a printing service, check its own requirements:

- **Trim size:** choose 8.5 x 11 in (sometimes listed as "US Letter" or "Letter portrait").
- **Bleed:** nothing runs to the edge of the page, so choose "no bleed". If the service only accepts files with bleed, the page size and margins are constants at the top of `src/app/book/bookPdf.ts`; add 0.125 in (9 pt) on each side.
- **Minimum page count:** many services need 20 to 24 pages or more for a bound book. A short book may need a few more recipes, or blank pages added in the service's editor.
- **Cover:** the PDF is the interior. Most services make the cover separately in their own editor.

The fonts are under the SIL Open Font License 1.1; the license is in `src/app/book/fonts/OFL.txt` and is served at `/licenses/Lora-OFL.txt`.

## Changing the passphrase

```sh
npx wrangler secret put PASSPHRASE
```

The change takes effect immediately and signs out every device, including family members', because session cookies are signed with a key derived from the passphrase. Sign in again as the owner with the new passphrase, then send each person a new link from the People screen. Any sign-in lockouts also reset.

## Security notes

- **Who is who.** The `PASSPHRASE` secret signs in only the owner. Everyone else signs in with a one-time link the owner makes on the People screen. A link is a 256-bit random secret, works once (it is deleted as it is used), expires after 7 days, and only its SHA-256 hash is stored. Only the newest 3 unused links per person are kept.
- The secret sits after the `#` in the link (`/welcome#...`), so browsers never send it in an address, a Referer header or a server log. The app sends it once, in the body of a POST, then removes it from the address bar.
- **Each person's recipes are private.** Every recipe, ingredient, step, search, Recently deleted and export query is filtered by the signed-in person. Someone else's recipe answers 404, as if it did not exist. The database refuses a recipe without an owner and refuses to change a recipe's owner.
- Only the owner can list people, add or rename them, make links for them, or sign them out everywhere. Anyone can make a link for their own other devices.
- On a shared phone, saved copies and unsent changes are kept per person, and the app stops sending one person's changes before anyone else signs in. Signing out deletes that person's saved copies from the phone.
- Every `/api/*` route except the two sign-in routes rejects requests without a valid session before touching the database. Forged cookies are rejected by a signature check alone.
- Only a SHA-256 hash of each session token is stored. Client IP addresses are stored only as keyed hashes, for the sign-in rate limit (5 failures in 15 minutes, then a 15-minute lockout). Wrong passphrases and wrong or used links both count.
- Changes must come from the app's own origin and be sent as JSON, which blocks cross-site forms.
- All SQL uses prepared statements. Recipe text is rendered as text only, under a `Content-Security-Policy` of `default-src 'self'`.
- Logs record the route template, method, status and duration only, never recipe text or tokens.

## Decisions and defaults

The requirements left four questions open. Until they are answered, the app uses these defaults:

| Question | Default in v1.0 | To change it |
| --- | --- | --- |
| Q1. "Ba" or "Bà" in the title | "Ba's Recipes", as written in the requirements | Edit `APP_TITLE` in `src/shared/config.ts`, plus the title in `index.html` and `public/manifest.webmanifest` |
| Q2. Phone or computer | Designed for a phone first (375 px wide), and works on tablets and computers | Nothing needed |
| Q3. Family view-only access | Not included. Each person has a private book; nobody can see another person's, the owner included | Would be FR-13, a read-only share link |
| Q4. Photos | Not included | Would be FR-14 |

The dedication line and welcome text are also in `src/shared/config.ts`.

Other choices worth knowing:

- **Offline saving.** Edits are kept in the browser's IndexedDB and sent in order when the connection returns; the service worker only caches the app itself. Background Sync would have let a closed tab finish sending, but Safari does not support it, so the queue lives in the page and drains the next time the app is open.
- **Recipe note length.** The requirements set limits for every field except the short note; it is capped at 500 characters.
- **Two devices at once.** The open recipe checks for changes from other devices every 15 seconds (and whenever the tab comes back into view) and reloads with "Updated on another device" if it finds any.
- **Empty rows** are removed when a recipe is finished, as the requirements say. An ingredient with an amount but no name is kept and flagged in the editor.
