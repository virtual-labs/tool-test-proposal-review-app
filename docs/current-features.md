# Current application features

Reviewed against repository source on 24 November 2026. This describes implemented behaviour, not a certification of the live deployment.

## Roles and screens

| Role | Workspace and access |
|---|---|
| LDC | My Workspace, My Rank Dashboard, My Selection Dashboard, Domain Dashboard and Summary Dashboard; My Assistant Reviewers Dashboard when assistant assignments exist. Saves drafts and submits assigned final reviews. Detailed final-review access covers own submissions and reviews explicitly shared by other active LDCs in the same domain. |
| Assistant Reviewer | Assigned, Draft and Submitted to LDC cards. Saves own answers and hands them to the assigned LDC; cannot overwrite an existing LDC draft. Can view an assigned final review but cannot download final-review PDFs. |
| PIC | Institute-scoped PIC Dashboard and Rank Dashboard. Domain, Status and Set filters; Reviewed/Pending/Selected cards above the PIC filter panel. |
| Admin | Review Dashboard, Reviewer Dashboard, Rank Dashboard, User Dashboard, Domain Summary and Institute Summary. No My Selection Dashboard or Proposal Dashboard. Review/Rank monitoring has Domain, Institute and Reviewer filters; no Status filter. Reviewer Dashboard includes Domain, Institute, Reviewer and Set filters. |

PIC/LDC dual-role users switch Active Role. Access checks still run on the server: displaying the reviewer name does not grant additional review access.

## Shared interface

- Sign-in tagline: “A shared workspace for lab proposal reviews”. Email OTP, separate Help and role-specific User Guide dialogs.
- Original portal Arial typography, colours, compact controls and dashboard heading styles; My Assistant Reviewers Dashboard also uses the shared 30px heading.
- Personal LDC workspace retains Saved Draft Proposals. My Workspace has Reviewed, Saved Draft, Pending, Selected and Shared Reviews cards. Domain Dashboard has Reviewed, Pending, Ranked, Selected and Shared Reviews cards; no Saved Draft card. View Review is available in its Shared Reviews table. Domain pending includes saved drafts.
- Admin/PIC pending also includes saved drafts without exposing private draft answers. Admin Reviewer Progress excludes Admin, Assistant Reviewer and PIC accounts (based on the primary Role in Users); Reviewer Dashboard adds Ranked and Selected after Submitted. PIC Reviewer Progress applies the same primary-role exclusions and includes LDCs from any institute assigned to or having reviewed the PIC institute’s filtered proposals. Domain Progress and Reviewer Progress include total rows for Admin and PIC; reviewer workload totals can count a proposal more than once.
- Pending tables have no date column. Saved Draft Proposals uses Updated on; other proposal tables use Submitted on. Rank monitoring uses Last Updated.
- Recognized timestamps display as date-only text, with the full formatted timestamp on hover. Formatting is IST, at minute precision; unknown legacy strings remain unchanged. PDF timestamps remain visible because PDFs have no hover UI.
- S.No. is shown in proposal boards, ranking tables, Admin directories and View Review's ratings table. It follows selection checkboxes where present and follows displayed row order. Assistant list/progress tables do not all have S.No.
- View Review displays Reviewer for every authorized role, falling back to assistantName or Not recorded. Assistant Reviewer is separately displayed when supplied. Completed reviews remain read-only.

## Rankings

- Rank 1 is highest priority. Each reviewer maintains an independent ranking list for each domain and set.
- Current form: eight ratings from 1–6. LDC Overall Score totals the first seven ratings (maximum 42); Admin/PIC Overall Rating displays the eighth rating out of 6.
- Generation is explicit: Generate Rankings saves score-descending ranks, breaking ties by Proposal ID. Reading a dashboard or submitting a review does not automatically generate ranks.
- Manual ranks must be unique within each reviewer/domain/set. Unranked proposals sort first ascending, with Proposal ID ties. Clearing all ranks is supported.
- Add / View/Edit opens a justification editor. Submit stages the edit; Save Rankings persists it. Cancel/Escape discards dialog edits. Read-only View popups are used in monitoring/domain tables.
- LDC ranking totals use a compact summary. Monitor cards show Count / Total Proposals for the filtered reviewed set.
- PIC Rank Dashboard has a Reviewer Rankings panel containing cards, Domain/Status filters, result explanation and table. Status means proposal status (Reviewed/Pending), not Ranked/Unranked; use the cards for rank state. Since ranking results contain completed reviews, Pending can produce empty results.
- Generate Rankings sits at the right of the download/selection toolbar beneath Ranking Guidelines. Ranking Guidelines contains seven points.

## Downloads

PDF downloads use an A4 form layout: bold metadata, reviewer name, visible reviewed timestamp, rank/justification, clickable proposal link, a bordered S.No. / Evaluation Parameter / Rating table, comments and footer. Long comments flow onto additional pages. Historical reviews preserve their recorded scale and legacy feedback. Built-in fonts have limited non-Latin support.

Admin/PIC can download from View Review. LDC downloads authorized own or shared reviews using selection toolbars. Assistant final-review access is view-only. Records without a detailed review cannot be downloaded.

## Spreadsheet imports

Use exactly Proposals, Users, Completed Reviews and Draft Reviews. A separate Rankings tab is not read. Required headings are defined in src/domain.js and listed in the private manual; heading whitespace is trimmed, but duplicate headings after trimming fail.

- Review ID heading is required; imported values need not use UUID syntax. Use stable, unique, non-empty IDs as an import convention. The code does not enforce imported ID uniqueness; completed reviews are associated by Proposal ID and there should be one completed review per proposal.
- Preserve Proposal ID, reviewer email, domain, form version and original rating scale. Do not label historical 1–5 data as version 2.
- Prefer explicit ISO timestamps, for example 2026-10-14T10:15:28.000Z (UTC), equivalent to 2026-10-14T15:45:28+05:30 (IST). Never append Z to local time without conversion.
- Native Sheets date/time cells are interpreted using the spreadsheet timezone. Slash-formatted plain text is not parsed as a date, so sorting/date-only display can be incorrect. Do not infer the timezone of imported records; confirm it first. Preserve blanks and row associations.
- Rank is numeric; Rank Justification and Rank Updated At are optional metadata created by ranking writes. Rank Order Mode is optional: changed manual rank saves write Manual. It does not replace Rank or select an automatic-ranking mode.

See [deployment](deployment.md), [verification](verification.md), and [UI alignment](ui-alignment.md). No new environment variables are required for these interface changes.

## Proposal Set filter

All proposal dashboards offer All sets, Set A and Set B. Set A matches Proposal IDs beginning with `A_`; Set B matches `B_`. Other IDs appear only under All sets. The User Dashboard is unchanged. Set combines with existing filters and updates proposal counts and monitoring progress. Clear filters resets it. Downloads select from visible rows. In My Rank Dashboard, switching sets preserves edits; Save Rankings saves edits across sets and Generate Rankings still ranks the reviewer’s full list. No spreadsheet column or configuration change is required.

## Summary Dashboard

Admin, LDC and Assistant Reviewer users can open Summary Dashboard to see portal-wide aggregate counts, including across domains and institutes. The Domain-wise Summary and Institute-wise Summary each show Proposals, Experiments, Reviewed Proposals, Pending Proposals, Selected Proposals and Selected Experiments. Set filters use A_/B_ Proposal ID prefixes. Each unique nonempty Proposal ID in Proposals counts as one lab; duplicate IDs fail validation. A completed review or Reviewed proposal status counts as reviewed; all others, including drafts, count as pending. Completed Reviews records with no corresponding Proposals row are excluded. Experiments sum valid nonnegative whole numbers from the optional No. of Experiments column. Missing/invalid values are flagged as incomplete; missing domain/institute labels appear as Not configured. Only aggregate counts are exposed; access to proposal/review details is unchanged. The read-only getSummaryData API returns domains and institutes arrays and validates the active user.

Both Summary Dashboard tables include a Total row at the bottom. Totals follow the selected Set filter and remain at the bottom when sorting. Experiment totals retain any incomplete-count warning.

## LDC proposal selection

My Selection Dashboard has a Selected column with Yes, No, On Hold and - choices (default -). Choose values and click Save Selections to save. Only the author of a completed review can change its selection; historical rows without a completed-review record are not editable. Domain Dashboard → Selected Proposals shows saved Yes choices across the domain and follows the Set filter. Submit No, On Hold or - to remove a proposal from that card. Selection does not change review status or rankings. Download checkboxes remain separate. Unsaved choices persist across Set filters and card changes; navigation warns before discarding them. Same-account session recovery can restore them.

The saveProposalSelections write action uses the existing Sheets lock/batch flow and rejects stale or unauthorized edits. On first save it creates optional Selected and Selection Revision columns in Completed Reviews; no manual schema or environment change is required. Selected stores Yes, No, On Hold or -, and Selection Revision supports concurrent-edit checks. Blank selections read as -. Existing saved Yes/No values are preserved.

## Separate set rankings

Ranks are independent for each reviewer, domain and set. A_ IDs belong to Set A and B_ IDs to Set B; each can start at Rank 1. IDs without either prefix use a separate legacy group. Automatic generation starts at 1 independently in each group. Rank choices and Rank / Reviewer Total use the number of that reviewer’s reviewed proposals in the same domain and set, including other institutes. Set filtering changes visibility, while Save Rankings saves edits in all sets and Generate Rankings generates each group separately. Later duplicate ranks in spreadsheet row order within one group display as unranked; the first eligible valid rank remains ranked. Duplicate choices submitted through the UI are rejected. Reading dashboards never rewrites imported ranks. Existing ranks beyond a group’s proposal count remain unranked until corrected. No data migration or environment change is required.

## Compact Set filters and selected summaries

My Workspace and Domain Dashboard place the compact Set selector at the right of the table action row, even when there are no download actions. My Rank Dashboard places it beside Generate Rankings. Choose All sets to reset these selectors. Summary Dashboard has independent Set selectors at the right of each table heading; changing one updates only that table and its Total row. My Workspace adds a Selected Proposals card for your own saved Yes choices; Domain Dashboard continues to show domain-wide choices. My Workspace and Domain Dashboard each have five cards, including Shared Reviews; each group shares one desktop row and stacks on small screens. Summary tables and their Total rows now include Selected and Selected Experiments, based on saved Yes values in Completed Reviews and experiment counts from Proposals. Missing counts for selected labs are flagged as incomplete. No new configuration or spreadsheet columns are required.

## Admin selected proposals

Admin Review Dashboard shows Reviewed Proposals, Pending Proposals and Selected Proposals cards in one desktop row. Selected Proposals contains completed reviews with saved Selected = Yes and is read-only for Admin. The compact Set selector sits at the right of the table action row and combines with Domain, Institute and Reviewer filters; cards and progress totals follow those filters. Choose All sets or Clear filters to reset it. PIC also has an institute-scoped Selected Proposals card; only LDC review authors can edit selections and remarks.


### Selection remarks and table columns

LDC users can edit Remarks in My Selection Dashboard, then click Save Selections to save Remarks and Selected together. Remarks are optional (up to 10,000 characters). Admin/PIC and Domain Dashboard display them read-only. Pending and Saved Drafts do not have this field.

Selected Proposals columns are S.No., Proposal ID, Proposal Name, Experiments, Action (View Review), Overall Score (out of 42), Rank, Justification, Selected, Remarks, and Submitted on last. Domain Dashboard omits Action. PIC sees only its institute’s selected proposals and does not see Overall Score. Existing View Review permissions remain unchanged. Experiment totals follow the active filters.

The optional Remarks column in Completed Reviews is created on save; no manual sheet setup is needed. Remarks share Selection Revision concurrency protection, including a check against the original Remarks value.


### My Selection Dashboard

Only LDC users can open My Selection Dashboard. LDC sees all their own reviewed proposals, including -, No, On Hold and Yes, and can edit Selected and Remarks there. Admin and PIC have no My Selection Dashboard; their Selected Proposals cards show saved Yes choices read-only. Use Set to narrow the list. The columns match Selected Proposals, without Submitted on; PIC’s Selected Proposals card omits Overall Score. LDC can edit Selected and Remarks and save with Save Selections; Admin/PIC are read-only. View Review retains existing role permissions.

Remarks use Add / View/Edit / View dialogs, separately from Rank Justification. Submit in the dialog stages an edit; Save Selections saves it. Cancel discards dialog changes. Clear and submit the text to remove Remarks.

Summary headings are Domain (or Institute), Proposals, Experiments, Reviewed Proposals, Pending Proposals, Selected Proposals and Selected Experiments. PIC status options display Reviewed and Pending.


### Sharing completed reviews within a domain

LDC authors can use My Workspace, My Rank Dashboard, My Selection Dashboard or Domain Dashboard, check their own completed reviews and click Share. This grants all other active LDCs in the same domain read-only access, including PDF downloads, irrespective of institute or Set. Recipients use the *Shared Reviews* card in each of these four dashboards, with *View Review* and *Download Selected Reviews*. Set filters narrow the visible list. The Shared column is read-only Yes/No, updated by successful Share/Revoke Sharing actions. Only the author can share a completed review. Summary and Assistant dashboards are excluded. Save or discard unsaved ranking/selection edits before changing sharing. Mixed selections containing another reviewer’s reviews cannot be shared or revoked.

Recipients cannot change the author’s review, rank, selection, remarks or sharing. Sharing does not add assignments or increase Summary counts. Access is checked on each request against current active accounts, LDC roles, proposal domain, original sharing domain and author identity. Revoke blocks future views/downloads; it cannot recall downloaded PDFs or already viewed content. No notification emails are sent.

Optional Completed Reviews columns are created on first share/revoke: Shared With Domain (Yes/No), Shared Domain, Shared By, Sharing Revision. No manual setup or new environment variables are required. saveReviewSharing uses the existing atomic Sheets batch and lock, validates all rows before mutation, and rejects stale revisions. Existing Admin/PIC access remains scoped as before.

## Current labels and review presentation

*View Review* shows the current saved Selected status and Remarks. If Selected is - or empty, only the bold label Selected: appears; Yes, No and On Hold remain visible. Downloaded PDFs still show - for an undecided selection. In both outputs, Remarks uses a normal-size bold label with a colon and its value starts on the same line, for example Remarks: None. Rank Justification and Reviewer Comments are separate fields. Only saved values appear; existing downloaded PDFs do not update automatically. Assistant handoff views do not show final-review selection fields.

All tables have sticky column headings with normal page scrolling and aligned horizontal scrolling. Proposal and ranking titles/actions, summary titles/Set selectors, progress titles and directory titles also stay visible above their headers. Headings release at their table end. Print layouts are unchanged.

Clear removes checkbox selections; Clear filters resets filters. Shared Reviews is described as “Reviews shared by other LDCs in the same domain”. Reviewed Proposals replaces My Reviewed Proposals in ranking/selection cards and displays count / total. Shared review counts remain separate from personal assignments.

Share is disabled when all checked reviews are already shared. Revoke Sharing is disabled when none are shared. Both actions are available for a mixed selection of your own shared and unshared reviews.

## Dashboard state after refresh

The portal remembers your current dashboard and active card in the same browser tab, separately for each account and role. Saving, sharing and revoking preserve filters, but using *Refresh* or reloading the browser resets all filters. Reloading an open review or review form returns to its dashboard. Unsaved edits and checked rows are not restored after a browser reload; save your work first. If browser storage is unavailable, preferences survive in-app refreshes only.

## Admin Reviewer Dashboard (27 November 2026)

Admin navigation replaces Proposal Dashboard with Reviewer Dashboard. Reviewer Progress moves out of Admin Review Dashboard; PIC retains it. The new dashboard uses getAdminData with Domain, Institute, Reviewer and Set filters, and shows Reviewer, Domain, Assigned, Pending, Reviewed, Ranked, Selected, Not Selected and On Hold plus totals. Ranked uses valid ranks under the existing reviewer/domain/set validation; Selected counts the reviewer’s submitted reviews with saved Yes choices. No sheet columns or configuration changes are required.

## Filter reset and selection totals

Refresh and browser reload reset all filters, while retaining the dashboard and card. Filters are held in memory only; saving and sharing preserve them. Reviewer Dashboard lists reviewers alphabetically and shows Assigned, Pending, Reviewed, Ranked, Selected, Not Selected and On Hold. Not Selected means saved No, not undecided. Admin Review Dashboard adds a read-only Selected column and Selection Status filter only to Reviewed Proposals. Both summary tables add On Hold Proposals/Experiments and Not Selected Proposals/Experiments, including totals and missing-experiment warnings.

## PIC dashboard update — 30 November 2026

PIC navigation contains PIC Dashboard, Rank Dashboard and Summary Dashboard. LDC Summary access remains. PIC Reviewed Proposals now shows read-only Selected and a Selection Status filter (All, Selected/Yes, Not Selected/No, On Hold). Other cards do not show that filter. Set moves from the top panel to the proposal-table toolbar. The View Review PDF download action uses the same button styling as View Proposal.

## PIC institute and domain summaries

PIC Summary Dashboard contains Institute Summary followed by a compact Domain-wise Summary. Both show Submitted, Selected, On Hold and Not Selected rows, with proposal counts and sums of No. of Experiments. Submitted counts all matching institute proposals, including pending and undecided. Selection rows use saved Yes, On Hold and No; undecided choices are excluded from those three rows. The tables follow the Domain and Set filters on Summary Dashboard, independently of PIC Dashboard filters. Missing/invalid experiment counts are flagged as incomplete. getAdminData returns picSummary only for PIC, scopes by the proposal institute, and excludes review records without a corresponding proposal. Domain groups are alphabetical; status order is fixed. No new sheet columns or environment settings are needed. PIC Summary Dashboard remains scoped to the configured institute; proposal cards and progress tables stay on PIC Dashboard.

### Admin summary navigation

Admin uses Domain Summary and Institute Summary instead of Summary Dashboard. Each page has separate Proposals and Experiments tables with group name, Total, Selected, Not Selected and On Hold columns and a Total row. Each table has an independent Set filter inside its table card. Saved Yes, No and On Hold choices determine the respective counts; undecided proposals appear only in totals. Missing experiment counts remain marked incomplete. LDC and Assistant Reviewer retain Summary Dashboard.

Selection Pending is shown as a row in both PIC summary tables and as proposal/experiment columns in both Admin summary pages. It includes proposals without a recognized saved selection and retains warnings for missing experiment counts. PIC keeps the Submitted label.

### LDC dashboard layout

LDC Summary Dashboard contains only Domain-wise Summary for the signed-in LDC’s configured domain. Rows are Submitted, Selected, On Hold, Not Selected and Selection Pending; columns are Domain, Status, Proposals and Experiments. Set filters both counts. Admin headings are unchanged.

My Selection Dashboard has Reviewed Proposals, Shared By Me (the author’s currently shared reviews) and Shared with Me (reviews shared by other active LDCs). Reviewed Proposals omits Experiments, Overall Score and Justification and uses a wider Selected dropdown. Shared By Me supports existing sharing/revocation controls; Shared with Me remains read-only. Domain Dashboard tables omit Justification. My Rank Dashboard retains rank justification.

### Admin selection monitoring

Admin navigation orders Review, Rank, Selection, Reviewer, Domain, Institute and User dashboards in one desktop row. Review Dashboard has Reviewed and Pending cards only; selection status and Selected column are moved out of it. Selection Dashboard has four decision cards and a read-only table with proposal ID/name, experiments, reviewer, institute, selection status and remarks, plus serial numbers. Selection Pending includes unreviewed proposals. It has no Domain Progress table. Domain/Institute/Reviewer/Set and checkbox Selection Status filters narrow results. Options are alphabetical, with All first. Filter labels are bold and option text is regular. Admin Rank Dashboard omits Overall Rating, Last Updated and View Proposal; View Review remains.
