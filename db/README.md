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
   npm run db:migrate -- --status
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

## Later: the app's connection

When the backend switches to the database, `DATABASE_URL` is the **Transaction pooler** string
(port 6543) with the user changed from `postgres.<project-ref>` to `portal_app.<project-ref>`
and the `portal_app` password. It is not needed yet.

## Tests

`npm test` includes `tests/db-schema.test.js`, which applies the migrations to PGlite (PostgreSQL
running inside the test process) and checks the access rules. It needs no installation and never
touches Supabase.

## Importing the workbook

`npm run db:import` copies the live Google Sheets workbook into the database. It reads the
sheet with the app's own Google service account (read-only), so `GOOGLE_CLIENT_EMAIL`,
`GOOGLE_PRIVATE_KEY` and `GOOGLE_SPREADSHEET_ID` must be in `.env`, as they already are for the app.

```
npm run db:import                          # dry run: loads, checks, then undoes everything
npm run db:import -- --commit              # saves, only if every check passes
npm run db:import -- --commit --replace    # empties the imported tables first (final import at the switch)
```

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
