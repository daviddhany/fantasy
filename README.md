# دوري الأبطال (Champions League)

A private fantasy-football-style league for a church's fifth-grade children. Arabic-first (Egyptian) **and English**, RTL/LTR, **dark and light** themes, mobile-first.
Children manage fantasy squads made of their friends; points come from church activities; every player card has identical decorative stats.

Stack: Next.js 16 (App Router, TypeScript) · React 19 · Tailwind CSS 3 + shadcn-style components · Motion · Zod 4 · React Hook Form · react-easy-crop · Sharp · Supabase (Postgres, Auth, private Storage) · Vitest · Playwright. Lockfile: `package-lock.json`.

## What ships
* No sample data and no demo mode. A fresh install contains **one empty league** (default season settings, the shared card template, the six standard activities) and **one admin account**. Servants add children, rounds and everything else from the dashboard.
* Language switch (العربية / English) and light/dark switch in every header; both choices are remembered (cookie / localStorage). Server-side error messages are translated too.
* **The player card is the supplied artwork, used exactly as it is** (`public/card/frame.webp`, converted to WebP and nothing else). Its printed 90 rating and stats are the shared default for every child. The child is drawn on top of it; the name, price, earned points and C/VC badge are live text. Only if an admin changes the shared rating/stats does the card switch to a copy of the artwork without the printed numbers and draw the live values instead (`frame-custom.webp`, also used on the small pitch cards). The frame colour can be changed in Admin → Season and card.
* **Photos:** the child picks or takes a photo and can **remove the background** (runs on the phone with MediaPipe selfie segmentation, Apache-2.0; the WASM runtime and the 250 KB model are served by this app, no third-party CDN, nothing is sent anywhere for this step). The result is a transparent WebP that stands on the card like a real player cut-out. "Use the photo as it is" keeps a normal photo in a window. Without any photo a cartoon avatar stands on the card. The server re-validates everything and refuses a "cut-out" that is not really transparent.
* A child's data (display name, avatar, photo, team name and badge) can be edited **by the child** (My card page) **or by a servant** (Admin → Kids and access → click a name). Servant uploads need no moderation.
* **Dynamic prices:** a player costs the base price plus 1 per `priceStep` finalized points (capped by `maxPriceBonus`), set in Season settings. Teams keep a `bank`; selling is at today's price.
* **School years (grades):** grade 5 and grade 6 play in separate leagues: a child only sees, buys and ranks against children of their own grade (market, standings, published squads, photos). Every class belongs to one grade; the Excel import has an optional "السنة" column (5 or 6).
* **Classes:** three default classes (editable, more can be added; empty ones can be deleted). Every child has a code (A-001) and a class; with `classLeagues` on, kids only buy from and rank against their own class.
* **Roles:** super admin (creates admins and servant groups), admin, and class servants. An admin that belongs to a **servant group** or is assigned **specific classes** only sees and edits those classes' kids; settings, rounds, activities, sheets and exports stay with full admins. Manage it in Admin -> Admins.
* **Excel and Google Sheet:** Admin -> Data exports a workbook (kids with class and password column, attendance/recitation per activity per round) and imports it back; importing splits kids into classes and creates logins with random passwords (downloaded once as a file). Connect a Google Sheet (service account, `GOOGLE_SERVICE_ACCOUNT_JSON`) for live two-way sync: press sync or let the cron (`/api/cron/sync-sheet`) do it. In attendance cells a tick = default points, a number = custom points, غ = absent, blank = no change. Finalized and upcoming rounds are never changed by the sheet.

## Deploy (Vercel + Supabase)
1. Create a Supabase project. Copy **Project URL**, **anon key**, **service_role key** (Settings → API) and the **Postgres connection string** (Settings → Database; the Transaction pooler string is fine).
2. Put them in the host's environment variables (see `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `DATABASE_URL`, `CRON_SECRET` (random, >= 16 chars), optional `AUTH_EMAIL_DOMAIN`.
3. Create the schema from your machine: `npm run db:migrate` (reads `DATABASE_URL`) — or `supabase db push`.
4. Create the league and the first admin once:
   ```bash
   ADMIN_EMAIL=you@church.org ADMIN_PASSWORD='a-long-password' LEAGUE_NAME='دوري الأبطال' npm run db:init
   ```
5. Check everything: `npm run check:env` (environment, database, migrations, league, private storage bucket).
6. Import the repo in Vercel and deploy. `vercel.json` already declares the cron job (`/api/cron/lock-rounds`, every 5 minutes, authorised with `CRON_SECRET`). Health check: `GET /api/health` (returns 200 only if the database answers).
7. Log in at `/login` with the admin email, create rounds, add children, then press **كود دعوة** next to each child and hand the one-time code to the child or guardian. They activate their account at `/join` with a username and password (no email needed).

Other hosts: it is a standard Next.js server (`npm run build && npm start`, Node >= 20.9). Schedule `GET /api/cron/lock-rounds` with `Authorization: Bearer $CRON_SECRET` every few minutes.

## How it works
* `src/lib/domain/*` — pure, deterministic rules engine (squads, transfers, chips, captain rules, locking, scoring, corrections). It is the executable specification.
* `src/lib/store/pg-store.ts` — every mutation is one Postgres transaction (advisory lock → load → engine → diff → write). `pg-mapping.ts` maps the engine's state onto the normalised schema in `supabase/migrations`.
* Auth: Supabase Auth. Children have no email, so accounts use `username@AUTH_EMAIL_DOMAIN` internally (never emailed); admins sign in with their real email. `src/proxy.ts` refreshes session cookies.
* Authorization is enforced on the server (the service connection bypasses RLS); the RLS policies and SQL functions in the migrations stay as defence in depth for any direct client access.
* Privacy: child screens only receive aggregate view-models (no activity names, attendance flags or records); attendance and exports are admin-only.
* Photos: Sharp validates real content, limits decoded size, auto-rotates, crops to the card's photo window, re-encodes to WebP (all metadata/GPS removed), stores only the processed file in the private `player-photos` bucket, serves it through an authorised route, and deletes replaced files.
* Time: stored in UTC, shown in Africa/Cairo.

## Tests
| Command | What |
|---|---|
| `npm run test:unit` (or `npm test`) | 156 Vitest tests (including an 8-week season on a real Postgres): rules engine, scoring, chips, deadlines, idempotency, photo pipeline, privacy view-models, i18n completeness (every Arabic string has an English entry; no untranslated JSX text), the real migrations/RLS/SQL on an in-process Postgres (PGlite) and the Postgres store |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:e2e` | 13 Playwright tests on a phone viewport (one needs a sample portrait: `CUTOUT_SAMPLE=/path/photo.jpg`): invitation onboarding, photo crop → upload → replace → delete with private access, equal cards, squad building, transfers and deductions, chips, access control, admin bulk entry → lock → correction → finalize → standings, language and theme switching, child/servant profile editing, cut-out upload validation and rendering, real in-browser background removal (with `CUTOUT_SAMPLE`), and a "fits a phone" check of every screen in Arabic/dark and English/light |

Last run: 156/156 unit tests, 12 passed + 1 skipped (needs CUTOUT_SAMPLE) of 13 end-to-end tests (including the real background-removal check), type check clean, production build OK.
The end-to-end suite uses a **test-only** local backend (`APP_MODE=test`, `src/lib/testing`), which is hard-disabled when `NODE_ENV=production`; it is not used by the shipped app.

## Remaining limitations
1. **Not yet run against a hosted Supabase project** (needs your credentials). The SQL, store and mapping are verified on a real Postgres engine with stubbed `auth`/`storage` schemas; the Supabase Auth calls, Storage uploads and cookie refresh follow the documented APIs but were not exercised end to end. Run `npm run check:env` first and expect to fix small integration details.
2. The store loads every table per request and diffs on write: simple and correct for a class-sized league, not for thousands of users. The audit log is loaded in full.
3. Children without email cannot reset their own password; an admin resets it (Supabase dashboard). Disabling an account in the app blocks it from the app but does not delete the Auth user.
4. The player-card artwork was supplied by the project owner and looks like third-party game artwork: confirm you have the right to use it, or replace `design/card-original.png` and run `node scripts/prepare-card.mjs`.
   Background removal quality depends on the phone and the photo (a clear photo of one person works best, edges can be slightly soft); the child can always fall back to "use the photo as it is". The first removal downloads ~40 MB of WASM from this app.
5. Stored names (children, teams, custom round and activity names, challenge text) are shown as entered; only the system defaults ("الجولة 3", the six standard activities) are translated.
6. Login throttling is in-memory per instance.
9. Google Sheet sync is tested against a fake sheet only, not against real Google. Vercel Hobby limits cron frequency (use an external scheduler or the sync button). Sheet passwords stay in the sheet until you clear them (button in Admin -> Data).
10. Class scoping for admins is enforced in the app's server code, not by RLS; the SQL functions in `0003` are legacy (flat prices) and unused by the app.
7. Arabic/English copy has not been reviewed by a native or pastoral reviewer; no screen-reader or automated contrast audit; camera capture (`capture` attribute) not tested on physical phones.
8. By design (v1): no automatic bench substitutions; only the captain multiplier passes to the vice-captain.
