# Release: Development Tracking (Stage 2)

This runbook takes Development Tracking from the `feature/stage2-development` branch to the
live portal, first for two pilot institutes, then for everyone. Proposal Review keeps working
throughout; no maintenance window is needed.

Until an Admin opens it on the **Release** page, only Admins see Development Tracking. Switching
it off again hides the pages and keeps every plan, status and history, so each step can be undone.

## 1. Before the day

1. **Branch checks.** On `feature/stage2-development`: `npm run lint`, `npm test` and
   `npm run test:ui` all pass, and the latest commit is pushed.
2. **Choose the two pilot institutes**, and for each one the PIC who will take part and one or two
   people who will act as Lab Developers. Agree a 45-minute walk-through slot with each (section 4).
3. **Check that each pilot institute has selected labs.** On the Selection Dashboard, at least one
   lab per pilot institute should be *Selected*. If not, an Admin can allow a lab on the
   *Allowed Labs* page after the release, with the reason.

## 2. Release (about 20 minutes)

1. **Back up.** In GitHub → Actions → *Database backup* → *Run workflow*. Wait for the green tick
   and check the artifact is there.
2. **Apply the migration:** `npm run db:migrate`. It should list only `0008_development.sql`.
   This adds the Development Tracking tables and gives every current PIC the Development
   Tracking PIC role. The module stays switched off.
3. **Run `npm run db:preflight`.** Every line should be PASS, including
   *Development Tracking: switched off (Admins only)*. A NOTE that some PICs have no Development
   Tracking role means a PIC was added in a way the migration did not see; open that user in
   *Manage Users* and save once.
4. **Merge and deploy.**
   ```
   git checkout main
   git pull
   git merge --no-ff feature/stage2-development
   git push
   ```
   Wait for the Vercel deployment to finish.
5. **Check as Admin** on the live site: the sidebar shows *Development Tracking* with Development
   Dashboard, Lab Planning, Developers, Plan Approvals, Allowed Labs and Release, each with the
   note "not released yet". Proposal Review pages look and work as before. Save nothing yet.
6. **Open to the pilot.** *Release* → *Pilot institutes only* → tick the two institutes → *Save* →
   *Confirm*. "Now" reads *Pilot: open to …*.

To undo at any point: *Release* → *Off (Admins only)*. If the code itself must be rolled back,
revert the merge commit (`git revert -m 1 <merge commit>`, push); the tables stay and do no harm.

## 3. During the pilot (one to two weeks)

- Each pilot PIC plans at least one lab, the Admin approves it, the PIC gives developers access
  and assigns them, and the developers move at least one experiment to *Under Review*.
- The Admin approves one experiment and marks one *Hosted* with its link, and returns one plan
  with remarks, so every path is used once.
- Watch the *Development Dashboard* and export it to Excel once; check the numbers against what
  the institutes report.
- Note every question or problem with the page, the role and what was done.

## 4. Walk-through script for a pilot institute (45 minutes)

Share your screen or theirs. The person named does the clicking.

| Time | Who | Steps | What they should see |
|---|---|---|---|
| 0–5 | PIC | Sign in, choose *PIC* in *Active Role* if asked, open *Development Tracking → Lab Planning*. Open *PIC User Guide* → *Development Tracking* once. | Their institute's selected labs, *Not planned*. |
| 5–15 | PIC | *Plan* a lab: *Chosen experiments* or *Whole lab*, a financial year for each, optional start dates. *Save draft*, leave and come back, then *Submit for approval*. | The draft keeps their choices; after submitting, "waiting for Admin approval" and the plan locked. |
| 15–20 | Admin | *Plan Approvals* → *Review* → *Return with remarks* (for example "Start Experiment 3 next year"). | The plan leaves the list. |
| 20–25 | PIC | *Refresh*, open the lab again, read the remarks, change the year, submit again. Admin approves. | Experiments become *Planned*; *Lab Status: Planned*. |
| 25–30 | PIC | *Developers* → give access to the developer (name and email). On the lab's page, *Developers* section: choose the developer and team for two experiments, *Save* each. | The developer listed with *Experiments now: 2*. |
| 30–38 | Developer | Sign in with that email (role *Lab Developer*). *My Experiments* → *Update* → *Under Development* with a remark, then *Under Review*. *History*. | Only their two experiments; the timeline shows each step with their name. |
| 38–42 | Admin | On the lab's page, *Progress*: *Update* → *Approved*, then *Hosted* with the link. | *Lab Status: Partially Hosted*. |
| 42–45 | PIC | *Progress*: tick two experiments → *Move selected to* → *Deferred* with a reason → review → confirm. *Development Dashboard* → *Export to Excel*. | The preview lists what moves and what cannot; the dashboard counts match. |

Afterwards, ask: what was unclear, what was missing, and what took too long.

## 5. Release to everyone

When both pilot institutes have worked through section 3 without open problems:

1. Fix anything the pilot found (on a new branch, released the usual way).
2. Tell PICs, for example: "Development Tracking is now open in the portal. Sign in as usual and
   open *Development Tracking → Lab Planning*. The *PIC User Guide* explains each page."
3. *Release* → *Every institute* → *Save* → *Confirm*.
4. Run the backup workflow again.

## What the release changes

| Area | Change |
|---|---|
| Database | Migration `0008_development.sql`: the `development` schema (plans, developers, progress, history, settings, pilot institutes), its access rules and workflow functions. Every PIC gets a second, Development Tracking PIC role. |
| Sign-in | People with only the Lab Developer role can sign in once their institute can see the module. |
| Manage Users | Saving a PIC also gives them the Development Tracking PIC role. |
| Proposal Review | No change. |
