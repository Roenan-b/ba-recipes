# Testing

How each acceptance test from the requirements (section 7.1) is covered, and what has been run so far.

## Automated

Run everything with `npm run check`.

| Suite | Command | What it covers |
| --- | --- | --- |
| Unit | `npm run test:unit` | Accent folding, row position math, input limits, export-to-SQL, the save queue (merging edits, offline overlay), editor row operations, printable copy escaping, session cookie signing |
| Integration | `npm run test:integration` | Every `/api/*` route, run in the Workers runtime against a local D1 with the real migrations |
| Types | `npm run typecheck` | TypeScript strict mode across the app, Worker, tests and scripts |
| Lint | `npm run lint` | ESLint with the TypeScript strict rules and React hooks rules |

## Acceptance tests

| ID | Test | How it is covered | Status |
| --- | --- | --- | --- |
| T-1 | Hallway test: someone else adds a 6-ingredient, 5-step recipe on their phone, no help | Manual | To do on a phone |
| T-2 | Type a dish name, close the tab within 3 seconds, reopen on another device | Manual. The server side (draft created from the first save, listed under "Keep working on") is covered by integration tests | To do on two devices |
| T-3 | Stop at step 2 with 3 ingredients, reopen the next day | Integration: `last_step` is saved and returned with the ingredients. Opening at that step is done by the home screen link | API passes; check once on a phone |
| T-4 | Airplane mode while typing steps, reconnect | Unit: queued edits merge and survive. Sending on reconnect needs a real browser | To do on a phone |
| T-5 | Insert a step between two others, move an ingredient up | Integration: order persists and only the moved row is written. Unit: position math | Passes |
| T-6 | "Thịt kho trứng" with "nước mắm", search "nuoc mam" | Integration: found by dish and ingredient name without accents, text intact in responses and export | Passes |
| T-7 | Delete a recipe, restore it | Integration: restored with every row; not restorable after 30 days; the daily cleanup removes only expired ones | Passes |
| T-8 | Export, import into a fresh local D1 | Integration: export loaded into an empty database matches exactly. Also run by hand with `npm run restore:sql` and `wrangler d1 execute --local` into a new local database | Passes |
| T-9 | CPU time of sign-in and the heaviest list query under 10 ms | Manual, in the Cloudflare dashboard after deploying | To do after deploy |
| T-10 | Every route with no cookie and with forged cookies | Integration: 401 on every route, and a counter on the database binding confirms no query ran | Passes |
| T-11 | Markup and SQL in recipe text | Integration: stored and returned as literal text, tables intact. React renders text only; the page has no raw HTML rendering | Passes |
| T-12 | 6 wrong passphrases in a row | Integration: locked out after 5 failures for 15 minutes, even with the right passphrase; unlocks afterwards | Passes |
| T-13 | Cross-origin POST with the session | Integration: 403 for another origin or no origin; JSON content type required | Passes |
| T-14 | Lighthouse, mobile profile: accessibility 95+, interactive under 2 s | Manual, on the deployed site | To do after deploy |

The integration tests were also checked against deliberately broken code (the session check and the origin check removed in turn) to confirm they fail when the protection is missing.

## Results so far (November 28, 2026)

- Unit tests: 43 passed.
- Integration tests: 80 passed.
- Typecheck and lint: no errors.
- Production build: succeeds.
- Smoke test of the built app with `wrangler dev`: pages and deep links load with the security headers, sign-in sets the hardened cookie, a recipe with Vietnamese text saves, is found by an unaccented search, exports, and restores into a fresh local database.

## Still to do by hand

The screens have been built and type-checked but not yet clicked through in a browser. Before the gift goes out:

1. Click through every screen in a desktop browser with `npm run preview`: add a recipe, use Enter to add rows, reorder by drag and by Move up / Move down, remove a row and undo, finish, view, edit, delete and restore, save a copy, print.
2. Deploy, then on a real iPhone or Android phone: T-1, T-2, T-3, T-4, and "Add to Home Screen".
3. T-9 in the Workers dashboard and T-14 with Lighthouse.
4. Record the results in this file.
