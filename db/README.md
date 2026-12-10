# Database (PostgreSQL on Supabase)

The schema lives in `db/migrations/` as numbered SQL files. `npm run db:migrate` applies the
files that have not been applied yet, in order, each in its own transaction, and records them
in `app.schema_migrations`. Never edit a file that has been applied: add a new numbered file.

| File | Contents |
| --- | --- |
| `0001_schemas_and_roles.sql` | Schemas `core`, `review`, `audit`, `app`; the `portal_app` login role |
| `0002_core.sql` | Institutes, domains, modules, roles, users, user roles, proposals, proposers, experiments |
| `0003_review.sql` | Assignments, review criteria, drafts, final reviews and ratings, rankings, selections, sharing |
| `0004_audit.sql` | Append-only change log and its triggers |
| `0005_access.sql` | Helper functions, privileges and row-level security for `portal_app` |
| `0006_list_order.sql` | Keeps users, proposals and reviews in the order the sheet listed them |

## One-time setup on your PC

1. Install the new packages:

   ```
   npm install
   ```

2. Download Supabase's SSL certificate from the project's database settings (SSL configuration)
   and save it outside the repository, for example `E:\virtual-labs\supabase-ca.crt`.

3. Add these lines to `.env.local` or `.env` (both are ignored by Git; `.env.local` wins if both set a value):

   ```
   DATABASE_MIGRATION_URL=<Session pooler string from Connect, port 5432, with the database password>
   DATABASE_CA_CERT=E:\virtual-labs\supabase-ca.crt
   ```

4. Check the connection. This changes nothing and should list five pending files:

   ```
   npm run db:migrate:status
   ```

5. Apply the migrations:

   ```
   npm run db:migrate
   ```

6. Give `portal_app` a password. In the Supabase SQL Editor, run this once with a newly generated
   strong password, and do not save it as a snippet. Keep the password in your password manager.

   ```sql
   alter role portal_app with password '<new strong password>';
   ```

7. Check the result in the SQL Editor:

   ```sql
   select filename, applied_at from app.schema_migrations order by filename;
   ```

   Five rows mean the schema is in place.

## The app's connection

`DATABASE_URL` is the **Transaction pooler** string (port 6543) with the user changed from
`postgres.<project-ref>` to `portal_app.<project-ref>` and the `portal_app` password. The app
connects as `portal_app` only, so the access rules in `0005_access.sql` apply to every request.

`DATA_SOURCE` chooses where the portal keeps its data: `sheets` (the default, and what the live
portal uses) or `postgres`.

With `postgres`, each request runs in one database transaction that carries the user's identity:
the portal reads the data, applies the same rules as before (they live in `src/domain.js`, unchanged),
and writes back only the rows the action changed. Saves wait for each other, as they did with the
sheet. If anything fails, nothing is saved and the user is asked to refresh and check. Every change
is recorded in `audit.audit_log` with the user who made it.

Columns the sheet kept by hand (a proposal's Status, Reviewer, Reviewer Email and Review Date) are
worked out from the final reviews instead, so they can no longer disagree.

Pointing a local copy at the database (`DATA_SOURCE=postgres` in `.env`) changes the database for
real. Once anything has been saved that way, `npm run db:import:replace` refuses to run, so that a
re-import can never wipe real work. Browsing is safe; save only when that data is meant to stay.

## Checking that the database shows what the sheet shows

```
npm run db:compare
```

Signs in, in memory, as every active user in every role they hold, opens every read screen
(plus proposal and review pages for a sample of proposals) once from the Google Sheet and once
from the database, and lists any difference. It writes nothing. It needs the Google settings,
`DATABASE_URL` and `DATABASE_CA_CERT`.

Differences that are expected, because the database stores real dates where the sheet has text:

- Reviews whose Submission Date/Time is typed text (for example `13/11/2026 22:38:59`) show as
  that text in the portal today and are listed last; the database shows them as dates, in time order.
- An LDC's "rankings last updated" time can show as raw text today; the database shows a formatted time.

Email addresses are compared in lower case, and revision tokens are not compared.

## Tests

`npm test` includes `tests/db-schema.test.js`, which applies the migrations to PGlite (PostgreSQL
running inside the test process) and checks the access rules. It needs no installation and never
touches Supabase.

## Importing the workbook

`npm run db:import` copies the live Google Sheets workbook into the database. It reads the
sheet with the app's own Google service account (read-only), so `GOOGLE_CLIENT_EMAIL`,
`GOOGLE_PRIVATE_KEY` and `GOOGLE_SPREADSHEET_ID` must be in `.env`, as they already are for the app.

```
npm run db:import            # dry run: loads, checks, then undoes everything
npm run db:import:commit     # saves, only if every check passes
npm run db:import:replace    # empties the imported tables first, then saves (re-import, final import at the switch)
```

Use these named scripts rather than `npm run db:import -- --commit`: PowerShell drops the `--`,
and npm then reads `--commit` as one of its own options.

What it does:

1. Reads six tabs: Users, Proposals, Completed Reviews, Draft Reviews, Dropdown-lists and
   Proposal Experiments.
2. Lists **problems** (missing ratings, unknown names or emails, wrong experiment counts) and stops
   before touching the database if there are any. Fix them in the sheet and run it again.
3. Lists **notes**: details it could not place safely, such as a phone number that cannot be tied to
   one proposer. These are not imported; the rest of the row is.
4. Loads everything in one transaction and runs the checks: row counts, selection totals, ranks per
   reviewer, every review's score out of 42, experiments per proposal, experiment IDs from EXP-0001,
   and a field-by-field comparison of 20 proposals. If any check fails, nothing is saved.

`--replace` is refused once the portal itself has saved anything to the database, so live data
cannot be wiped by a second import.
