# Aarambh 2.0 — Event Console

A Vite/React/TypeScript site with a private participant workspace and admin panel. Supabase provides persistent Postgres, Auth and Storage. Redeploying does not reseed the live database, replace users, or change passwords.

## Deploy to Vercel

1. Import the source repository, or extract the portable archive and import its project folder as the root. Use **Node 22.x**, framework **Other**, `npm ci --include=dev --no-audit --no-fund`, and `npm run build`. Leave Output Directory on automatic: the build emits Vercel Build Output API v3. Do **not** publish the repository root.
2. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable/anon key), and `SUPABASE_SERVICE_ROLE_KEY` in **Project Settings → Environment Variables**. Mark secrets sensitive and assign the correct Production and Preview scopes. A local `.env` is not automatically uploaded as production configuration. The managed installation already receives its service credential at runtime.
3. To keep the current data, retain the existing Supabase project, service credential, Auth IDs, signer record and storage buckets. **No migration, reseeding or bootstrap is needed simply to redeploy this installation.** For a different project, follow the setup instructions below.
4. Use Vercel's Git deployment or an authenticated `vercel --prod`. Redeploy after changing environment settings. The existing `#portal`, `#admin` and all seven `/api/*` resource URLs continue to work.

## Codebase

- `src/`, `public/`: frontend, artwork, local fonts and public documents.
- `api/`: original resource handlers and shared server-only Supabase client.
- `server/dispatch.mjs`: explicit allowlist for event, session, teams, participants, posts, results, certificates and the admin-only source download. No URL-controlled imports.
- `scripts/vercel-output.mjs`: packages static CDN content and one bounded Node function. Neither helpers nor source files are routed publicly.
- `supabase/migrations/`: schema, foreign keys, indexes, server-only database access and bucket definitions.
- `supabase/public-content.json`: public event content only. No account passwords, sessions, private rosters, signed credentials or unpublished results.
- `OPERATIONS.md`: administration workflows and security model.

## Local environment

```sh
cp .env.example .env
# Populate the server settings locally; do not add them to Git.
npm ci
npm run check:env
npm run build
```

`npm run dev` starts the local full-stack server, including the `/api/*` routes the website needs. `npm run preview` serves the frontend only; use `vercel dev` with a linked Development environment for the frontend and API together. `npm run build` does not require a live database key. The function initializes its client at request time.

`.gitignore` and `.vercelignore` exclude live `.env` files, private key files, build artifacts and local workspace metadata. Despite the historical `NEXT_PUBLIC_` names, the Supabase settings are server-side only. Vite does not expose the `NEXT_PUBLIC_` or `VITE_` namespaces to application code. **Never put secrets in `public/`, `VITE_*` or the portable deployment manifest.** The managed preview's host-provided public bindings are stripped from the exported `vercel.json`.

**Login configuration:** `AARAMBH_ADMIN_USERNAME` defaults to `admin`; `AARAMBH_DEMO_USERNAME` defaults to `demo`. These are external login names for the existing pinned accounts, not new identities. Set any overrides in local `.env` and Vercel. The underlying Supabase Auth account identifiers stay unchanged.

`BOOTSTRAP_ORGANIZER_PASSWORD` and `BOOTSTRAP_DEMO_PASSWORD` are private local setup values, not a password fallback in the website. Supabase Auth remains authoritative. On a new project, provision with `npm run db:seed -- --accounts`. To explicitly rotate the existing administrator password from `.env`, set `AARAMBH_ORGANIZER_USER_ID`, `BOOTSTRAP_ORGANIZER_PASSWORD` and your server credentials, then run `npm run admin:rotate`. This verifies the account and staff roster before changing the password and invalidating old portal sessions. A normal build/deploy never rotates a password. If you change the password in **Account security**, update any private local copy manually.

Keep `.env` owner-readable only (`chmod 600 .env`); do not export it, use real secrets in `.env.example`, or set login passwords as Vercel runtime variables. Passwords for other participants are not exported. On an independent deployment supply `SUPABASE_SERVICE_ROLE_KEY` from the corresponding Supabase project's server settings: a managed, runtime-only key is not included in the source download. Never rotate the existing service credential without migrating encrypted records, including the issuer signing key.

## A fresh Supabase project

1. Apply all SQL files under `supabase/migrations/` in filename order using a trusted migration pipeline or the Supabase SQL Editor. They create the application tables, single-certificate registry, server-only access policies and storage buckets without dropping live records. Review and back up a live database first. Deployment never runs migrations automatically. See `CREDENTIALS.md` for typed awards, passes, QR scanning, imports and print templates.
2. Enable password authentication and disable public signup and unused OAuth providers. Configure your local `.env`. Use an independent database for Preview if preview builds should not modify production.
3. `npm run db:seed` seeds **only empty** public content tables. For new Auth users, set unique bootstrap passwords (16+ characters) in the local environment and run `npm run db:seed -- --accounts`. Existing users must be identified by their trusted UUIDs; bootstrap never claims an existing email or resets an existing password.
4. Set the returned **non-secret** `AARAMBH_ORGANIZER_USER_ID` and `AARAMBH_DEMO_USER_ID` in Vercel and `.env`. The bootstrap prints IDs, never passwords or tokens. A fresh demo's fictional roster is initialized on its first authorized sign-in. Certificates and results are never invented by the seed.
5. Keep `aarambh-certificates` private (PDF only) and `aarambh-media` public for published JPG/PNG images. File uploads are limited to 2,500,000 raw bytes. Supabase plan quotas for database, Auth, storage and egress are independent of Vercel.

## Hobby compatibility and limits

Checked against Vercel documentation on **1 December 2026**. This describes the code's deployment requirements, not the billing plan of the hosted preview.

| Item | Configuration |
| --- | --- |
| Functions | One shared production Node function, below Hobby's 12-function limit. No scheduled jobs, Edge middleware or multi-region requirement. |
| Runtime | 30-second timeout. No persistent worker or keep-alive job. |
| Payload | 4,000,000-byte request guard. A 2.5 MB upload becomes about 3.34 MB base64, leaving JSON headroom below the 4.5 MB function payload limit. Private PDF responses are bounded by the original file limit. |
| Bundle | Build refuses a function over 10 MB uncompressed, well below Vercel's 250 MB limit, and static output above a conservative 15 MB project budget. Fonts, images and public documents are CDN assets, not function dependencies. |
| Cache | Hashed frontend assets are immutable; replaceable artwork/fonts/documents are cached briefly. Anonymous public event reads have a 30-second CDN cache. Sessions, participant records and authenticated downloads are never CDN cached. |
| Database | Existing Supabase persistence, not an ephemeral serverless filesystem or a paid Vercel database add-on. |

**Hobby is conditional on personal or non-commercial use.** Confirm the event's eligibility, including its participation fee, with the provider. Configuration cannot guarantee unlimited free traffic. Monitor Vercel Usage: the documented monthly allowances include 1M function invocations, 100 GB fast transfer, 4 active CPU-hours and 360 GB-hours provisioned memory. Monitor Supabase usage separately. Exceeding quotas can interrupt service; do not use artificial keep-alives or quota workarounds.

References: [Hobby plan](https://vercel.com/docs/plans/hobby), [function limits](https://vercel.com/docs/functions/limitations), [function count](https://vercel.com/docs/functions/runtimes), [terms](https://vercel.com/legal/terms), [build output](https://vercel.com/docs/build-output-api/primitives).

## Portable source handoff

Sign in to **Admin Panel → Download source** to download the exact release package. The gateway checks the organizer session on every download; the public and participant roles cannot access the archive. The build refuses an archive over 4 MB so it stays below the function response limit. No source is added to the public CDN directory.

```sh
npm run build
# To regenerate just the source archive, run: npm run package:source
```

`artifacts/aarambh-vercel-source.tar.gz` contains the application, lockfile, clean Vercel config, static assets, public seed, migrations and `.env.example`. It excludes live environment values, secrets, private participant data, node_modules, editor instrumentation and build outputs. The archive is intentionally not served from `public/`.

Smoke test after deployment: confirm `/api/event` returns public event data, signed-out `/api/teams` returns 401, unknown API routes return 404, and participant login and private PDF downloads still work. The shared production gateway adds `X-Aarambh-Runtime: shared-node` to API responses.
