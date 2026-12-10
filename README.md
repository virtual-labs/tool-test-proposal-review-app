# Virtual Labs Proposal Review — React + Node.js

The existing proposal review workflows, rebuilt with **React and Vite** on the frontend and a **Node.js API** for Vercel. Application data is kept in **PostgreSQL** (Supabase). Login uses **email OTP** rather than passwords.

## Documentation

- [Colour Palette](docs/color-palette.md): shareable UI colours, usage notes and CSS variables.

- [User Guide](docs/user-guide.md): sign-in, role-by-role workflows, rankings, downloads and troubleshooting.
- [Technical Guide](docs/technical-guide.md): architecture, source map, API, data, authentication, development and operations.

## Architecture

Browser → React interface → same-origin Node.js `/api` → PostgreSQL (Supabase, connecting as `portal_app`).

- React components: login, workspace cards, sortable tables, filters, review forms, assistant handoff, monitoring, rankings, downloads and help.
- PostgreSQL: users, proposals, assignments, reviews, ratings, rankings, sharing, selections and drafts, with an audit log of every change. Each request runs in one transaction carrying the signed-in user, and row-level security decides what that user may read and change. See [db/README.md](db/README.md).
- The review rules (`src/domain.js`) work on a sheet-shaped copy of the data read in that transaction; a save writes back only the rows it changed. Saves wait for each other inside the database.
- Redis REST: short-lived OTP challenges, resend cooldowns, rate limits and two-hour sessions.
- Google Sheets is no longer used by the portal. The import script (`npm run db:import`) reads the old workbook once, at switch-over.
- Standalone Apps Script MailApp relay: sends OTP emails and final-review confirmations through signed server requests. See [relay setup](apps-script-email/README.md).
- PDFKit: submitted-review PDFs. Existing role/ownership restrictions remain enforced on the server.

Apps Script is used only for email delivery. The application UI and API run on Vercel; no Cloudflare proxy, credential spreadsheet or password provisioning is required. Historical password credentials are not read; no external spreadsheet is deleted or changed automatically.

## Local setup

Use Node.js 22 or 24, with the same major selected in Vercel.

```sh
npm ci
```

Copy `.env.example` to `.env` (or `.env.local`) and fill in server-side configuration. Set up the database first, as described in [db/README.md](db/README.md).

| Variable | Required value |
|---|---|
| `APP_ORIGIN` | Exact origin, e.g. `http://127.0.0.1:3000` locally; HTTPS on Vercel |
| `DATABASE_URL` | Supabase transaction pooler (port 6543), signing in as `portal_app.<project-ref>` |
| `DATABASE_CA_CERT` | Path to the Supabase SSL certificate locally; the certificate text on Vercel |
| `REDIS_REST_URL` | HTTPS Redis REST endpoint supporting commands and EVAL |
| `REDIS_REST_TOKEN` | Redis REST authorization token |
| `OTP_SECRET` | Random server secret, at least 32 characters |
| `MAIL_RELAY_URL` | Apps Script web app HTTPS /exec URL |
| `MAIL_RELAY_SECRET` | Matching Script Property; random, at least 32 characters, distinct from OTP_SECRET |
| `PORT` | Optional local port; default 3000 |

Generate an OTP secret locally; do not commit or share its output:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Users sign in with the email registered for them in the database; the account must be active and hold a role. The Google settings (`GOOGLE_SPREADSHEET_ID`, `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`) are needed only by the import and comparison scripts, read-only.

Create and authorize the standalone email relay following [the step-by-step relay guide](apps-script-email/README.md). Deploy it as the sender account with access Anyone, protected by signed requests. It needs no separate sending-domain setup. Google account mail quotas apply; default relay cap is 80 attempts/day and five recipients are reserved from Google quota.

```sh
npm run db:migrate:status
npm run dev
```

Open `http://127.0.0.1:3000`. `npm run dev` runs the Node API and Vite React development middleware on the same port. Local development permits Vite's refresh bootstrap; built production assets retain a stricter script policy.

For a local production build:

```sh
npm run build
npm start
```

The detailed local checklist is `MANUAL_CONFIGURATION.md`, intentionally excluded by `.gitignore`. It is a workspace-only document and will not accompany a clone or push. It contains configuration steps and status, not secret values.

## OTP behavior

- Six-digit cryptographically random code, valid for ten minutes and accepted once.
- Each challenge is tied to the email and random challenge ID; only an HMAC digest is stored in Redis.
- Latest challenge only; requesting a replacement invalidates older codes.
- Sixty-second resend cooldown; maximum five attempts per challenge.
- Request limits: 5/email/hour, 10/IP/15 minutes, 100 globally/hour. Verification limits: 15/email/hour and 30/IP/15 minutes.
- Unknown/inactive emails get the same public message without an email being sent. This is response-content protection; timing differences from sending mail are not claimed to be eliminated.
- Delivery failures invalidate that challenge and log only a sanitized failure category. The public response remains generic; check Apps Script Executions and recipient spam folders if no code arrives.
- Account status and active role are rechecked in the database on every authenticated application request. Role switching rotates the session without extending its original expiry. Logout revokes the current session.
- Old password-authentication sessions use a different Redis namespace and cannot authenticate to the OTP application.

## Current interface features

The React app includes the finalized ranking guidelines, justification dialogs, role-specific user guides, login troubleshooting, filtered ranking totals, serial-number columns and unranked-first sorting. Admin/PIC monitoring uses Reviewed and Pending cards; pending includes saved drafts while draft answers remain private. See [current features and role access](docs/current-features.md) for the latest behaviour, date/import guidance and PDF permissions. The [parity report](docs/apps-script-parity-review.md) records the original migration gaps.

## Verification

```sh
npm run lint
npm test
npm run test:ui
```

`npm test` and `test:ui` run against a real PostgreSQL in memory (PGlite) with every migration and access rule; nothing connects to Supabase. Test data is written as small sheet-shaped tables in `tests/fixtures.js` and loaded with the same import as the production data. `test:ui` builds the React production bundle, then runs headless browser tests against a local fixture server with fabricated users, Redis and a test-only mail inbox. **The real application has no inbox endpoint, fixed OTP, or development login bypass.**

Edge is the default browser. For Chrome set `PLAYWRIGHT_CHANNEL=chrome`; install the chosen browser if needed. The CI workflow installs Chrome. Screenshots and browser artifacts are written under ignored `test-results/`. The visual reference is committed at `tests/browser/fixtures/original-portal.css` and resolved relative to the test file; CI does not need the sibling Apps Script project.

This project uses JavaScript/JSX; no TypeScript typecheck is configured. See `docs/verification.md` for observed results and remaining external checks.

## Vercel deployment

Import this repository in Vercel with framework preset **Other**, install command `npm ci`, build command `npm run build`, and output directory **dist**. `vercel.json` routes `/api` to `api/index.js` and sets a 60-second function budget.

The functions run in Mumbai (`bom1`, set in `vercel.json`), next to the database. Configure all required variables separately for Preview and Production. `PORTAL_READ_ONLY=true` pauses every save for maintenance while viewing keeps working. Set `APP_ORIGIN` to the exact intended deployment URL, then redeploy. Do not use `VITE_` prefixes for server credentials. Follow [the switch-over runbook](docs/switch-over.md) to move the live portal onto the database.

Official references: [React with Vite](https://react.dev/learn/build-a-react-app-from-scratch), [Vercel Node runtime](https://vercel.com/docs/functions/runtimes/node-js), [Supabase connection pooling](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Limits and operational notes

- Every save is one database transaction: it is saved completely or not at all. If it fails, the user is asked to refresh and check before retrying.
- After the switch the Google Sheet is no longer updated. Do not edit it expecting the portal to change; change data through the portal or the database.
- Unsaved review/ranking edits can be recovered in the same tab after session expiry when the same account signs in. Closing/reloading loses unsaved in-memory edits. Navigation warns before discarding changes.
- A failed confirmation email does not undo a saved review. There is no automatic email retry queue.
- Email OTP is single-factor authentication, not MFA. Mailbox access controls account access.
- PDFKit's built-in fonts have limited non-Latin support. Visually validate real names and multilingual/long comments before release; embed licensed Unicode fonts if required.
- Historical source provenance hashes are in `docs/source-manifest.json`; they record migration-time inputs, not an automatic verification of later sibling-project changes.
