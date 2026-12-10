# Switch-over: Google Sheets to PostgreSQL

This runbook moves the live portal from the Google Sheet to the Supabase database. Plan about
one hour at a quiet time. Saving is paused for most of that hour; signing in and viewing keep
working throughout.

Commands run in the project folder, on a network that allows ports 5432 and 6543.

## Before the day

1. **Tell users.** Example: "On <date>, <start>–<end> IST, the review portal will be in
   maintenance. You can view everything, but saving reviews, drafts, rankings and selections
   will be paused. Please don't start a review in that window."
2. **Check the branch.** On `feature/postgres-migration`: `npm run lint`, `npm test`,
   `npm run test:ui` all pass, and the latest commit is pushed.
3. **Add the Vercel variables** (Project → Settings → Environment Variables). These are only
   used once the new code is deployed, so adding them early changes nothing on the live site.

   | Name | Environments | Value |
   |---|---|---|
   | `DATABASE_URL` | Production, Preview | Transaction pooler (port 6543), user `portal_app.<project-ref>`, the portal_app password |
   | `DATABASE_CA_CERT` | Production, Preview | The **text** of the Supabase certificate (open the `.crt` file, copy everything from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`) |
   | `PORTAL_READ_ONLY` | Production | `true` (removed at step 8 on the day) |

   The Google variables stay for now; they are removed after the switch.
4. **Add the backup secrets in GitHub** (repository → Settings → Secrets and variables →
   Actions): `DATABASE_BACKUP_URL` (session pooler, port 5432, user `postgres.<project-ref>`),
   `DATABASE_CA_CERT` (certificate text) and `BACKUP_PASSPHRASE` (a long random passphrase; keep
   a copy in a password manager, a backup cannot be opened without it).
5. **Run `npm run db:preflight`.** Every line should say PASS, with "Saves made through the portal
   so far: none yet". Note the PostgreSQL version it prints; if it is above 17, change `PG_MAJOR`
   in `.github/workflows/backup.yml` to match.

## On the day

1. **Pause saving on the live portal.** In the Google Sheet, Share → find the service account
   (the `GOOGLE_CLIENT_EMAIL` address) → change Editor to **Viewer**. From now on every save on
   the old portal fails with "Could not confirm the update", and nothing is written. Nobody edits
   the sheet by hand from here on either.
2. **Load the final data:** `npm run db:import:replace`. It must end with every check PASS. It
   refuses to run if anything was already saved through the new portal; if that happens, stop and
   ask before going further.
3. **Compare:** `npm run db:compare`. Only the known differences should appear (the four B_CVE
   reviews whose dates are typed as text, and "rankings last updated" times shown as raw text in
   the sheet). Anything else: stop, and undo step 1.
4. **Pre-flight:** `npm run db:preflight` → "Ready."
5. **Deploy.** Merge the branch into `main` and push:
   ```
   git checkout main
   git pull
   git merge --no-ff feature/postgres-migration
   git push
   ```
   Vercel builds and deploys `main`. Wait until the deployment shows Ready.
6. **Check in read-only mode.** On the live site, sign in as an Admin, an LDC, a PIC and an
   Assistant Reviewer (or ask colleagues). Check: the Admin dashboard shows 268 proposals with
   267 reviewed; an LDC sees their reviews and rankings; a review opens and its PDF downloads; a
   save shows "Saving is paused for maintenance".
7. **Look at the logs** in Vercel (Deployment → Logs): no `DATABASE_WRITE_FAILED` or connection
   errors.
8. **Turn saving on.** In Vercel, delete `PORTAL_READ_ONLY` (or set it to `false`) for
   Production, then Deployments → latest → Redeploy. Environment changes take effect only after
   a redeploy.
9. **Check one real save.** Ask one LDC to save a draft (or do it yourself if you hold the LDC
   role), then run `npm run db:preflight`: "Saves made through the portal so far" should now
   count it.
10. **Tell users** saving is back.

## After the switch

- **Archive the sheet.** Rename it, for example "ARCHIVE — read-only since <date>", and keep the
  service account as Viewer. The portal no longer reads it; `db:import` and `db:compare` are only
  for the switch and should not be run again.
- **Remove the Google variables from Vercel** (`GOOGLE_SPREADSHEET_ID`, `GOOGLE_CLIENT_EMAIL`,
  `GOOGLE_PRIVATE_KEY`) after a week without problems, then redeploy.
- **Start the backups.** GitHub → Actions → "Database backup" → Run workflow. Check that it
  succeeds and that the run has an artifact named `vlabs-portal-<date>.dump.gpg`. It then runs
  every night at 02:00 IST and keeps 30 days.
- **Changing users, roles or assignments** is now done in the database (Supabase Table Editor or
  SQL), not the sheet. An admin screen for this is planned work.

## If something goes wrong

**Before saving is turned on (steps 1–7):** nothing has been saved in the database, so going back
is safe. Revert the merge on `main` (`git revert -m 1 <merge commit>`, push), wait for Vercel to
deploy, and set the service account back to Editor on the sheet. The old portal is back exactly
as it was.

**After saving is turned on:** new saves exist only in the database. Going back to the sheet
would lose them, so prefer fixing forward. To stop saves while investigating, set
`PORTAL_READ_ONLY=true` in Vercel and redeploy; viewing keeps working. Every change is in
`audit.audit_log` (who, when, before and after), so nothing is lost.

**Restoring a backup** (rarely needed; ask for help the first time):

1. Download the artifact from the Actions run and decrypt it:
   `gpg --decrypt vlabs-portal-<date>.dump.gpg > vlabs-portal.dump`
2. Pause saving (`PORTAL_READ_ONLY=true`, redeploy).
3. Restore over the current data, signed in as postgres on the session pooler (port 5432):
   `pg_restore --clean --if-exists --no-owner --single-transaction --dbname="<DATABASE_MIGRATION_URL>" vlabs-portal.dump`
4. `npm run db:preflight`, then turn saving back on.

Restoring replaces everything saved after the backup was taken.
