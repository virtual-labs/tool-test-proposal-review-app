# Technical Guide

Reviewed against repository source on 5 November 2026. This is a code and maintenance reference, not confirmation of live service configuration or deployment.

## 1. Architecture and service boundaries

The frontend uses React and Vite; the backend uses Node.js ES modules. Google Sheets is the persistent application database. Redis REST provides OTP/session state, rate limits and write coordination. A separately deployed Google Apps Script service sends email only.

```text
Browser / React
    | same-origin POST /api + session cookie
Node.js API (Vercel)
    |-- Google Sheets API: users, proposals, drafts, final reviews/ranks
    |-- Redis REST: OTPs, sessions, limits and locks
    |-- signed HTTPS POST: Apps Script MailApp email relay
    `-- PDFKit: authorised submitted-review PDFs
```

Apps Script is not hosted in Vercel. Vercel stores its deployment URL in MAIL_RELAY_URL and the signing secret in MAIL_RELAY_SECRET. The matching secret is set in Apps Script Script Properties. The browser never receives these credentials. There is no Cloudflare proxy or password database in this implementation.

## 2. Source map

| Path | Responsibility |
|---|---|
| client/App.jsx | Application state, navigation and role screens. |
| client/components/ | Login, dashboards, forms, tables, dialogs and review views. |
| client/api.js | JSON RPC transport, URL validation, rating definitions and form payload helpers. |
| client/hooks.js | Shared React hooks. |
| client/guide-content.js | In-app role instructions. |
| client/styles.css | Shared portal styling. |
| client/table-sort.js | Table ordering helpers. |
| api/index.js | Vercel API entry point. |
| src/http.js | HTTP validation, cookies, authentication/action dispatch and error responses. |
| src/config.js | Required environment variables and configuration validation. |
| src/auth.js | OTP challenges, verification and sessions. |
| src/coordination.js | Redis REST commands, rate limits and write locks. |
| src/service.js | Per-request Sheets reads, authorised domain calls, commits, PDF/email orchestration. |
| src/domain.js | Role/ownership rules, schema, drafts, handoff, reviews and rankings. |
| src/sheets.js | Sheets snapshots, cell conversion and queued atomic writes. |
| src/email.js | Signed relay envelope and delivery acknowledgement validation. |
| src/pdf.js / src/time.js | Review PDFs and time formatting. |
| src/diagnostics.js / src/errors.js | Sanitised diagnostics and expected application errors. |
| src/server.js / src/app-server.js | Local Node server, Vite middleware and compiled static-file serving. |
| apps-script-email/ | Standalone MailApp relay source, manifest and setup guide. |
| scripts/build.js / scripts/check-sheets.js | Production build checks and live read-only schema check. |
| tests/ / tests/browser/ | Node tests and Playwright workflows with fabricated services. |
| vercel.json | Build/output settings, API rewrite, function budget and security headers. |

## 3. Local development

Use Node.js 22 or 24 (package engines: >=22 <25). Keep the same major version in deployment.

1. Run npm ci.
2. Copy .env.example to .env.local and supply server-side values from the [README configuration table](../README.md#local-setup). Local scripts load .env.local; they do not automatically load .env.
3. Use a test spreadsheet copy and dedicated test Redis/email relay.
4. Run npm run sheets:check when ready to check real Google access/schema. This requires configured credentials and is separate from fixture tests.
5. Run npm run dev; open http://127.0.0.1:3000 unless PORT was changed. APP_ORIGIN must match.
6. For local production mode, run npm run build then npm start.

Required configuration: APP_ORIGIN, GOOGLE_SPREADSHEET_ID, GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY, REDIS_REST_URL, REDIS_REST_TOKEN, OTP_SECRET, MAIL_RELAY_URL and MAIL_RELAY_SECRET. PORT is optional. Both secrets must be at least 32 characters and must differ. GOOGLE_CLIENT_EMAIL is the service-account email; share the spreadsheet with it as editor and enable Sheets API access. Literal backslash-n separators in the private key are supported.

APP_ORIGIN is one exact origin, HTTPS outside local development. Do not prefix backend secrets with VITE_. Environment files and MANUAL_CONFIGURATION.md are gitignored; the private manual does not accompany a fresh clone. Tracked setup instructions are in the README and [email relay guide](../apps-script-email/README.md).

## 4. API contract and request flow

The API accepts POST /api with Content-Type application/json and a body shaped as:

```json
{"action":"session","args":[]}
```

Success: {"ok":true,"result":...}. Failure: {"ok":false,"error":"..."} with an HTTP error status. Body size is limited to 65,536 bytes. Requests are checked against APP_ORIGIN, except the unauthenticated session probe can return authenticated:false before configuration is loaded.

| Category | Actions |
|---|---|
| Authentication | requestOtp, verifyOtp, session, switchRole, logout |
| Reads | getInitialData, getProposal, getReview, downloadReview, getAdminProposals, getAdminUsers, getAdminData, getAssistantReview, getRankingData, getAdminRankings |
| Writes | saveDraft, submitToLdc, submitReview, autoRankProposals, saveRankJustification, saveRankings |

The write actions are saveDraft, submitToLdc, submitReview, autoRankProposals, saveRankJustification and saveRankings. Existing domain RPC calls retain a legacy first argument slot; service.js substitutes an internal cookie marker and uses the server session as the principal. Do not treat a client-supplied identity argument as authentication. Use the existing client calls and domain signatures when extending payloads.

Authenticated domain calls load a fresh snapshot, validate the active user and enforce role/ownership rules. Writes run under a spreadsheet-scoped Redis lock, queue changes, and commit one Sheets batch. Emails are sent after commit; a mail failure does not roll back the review. PDF creation follows authorised review retrieval.

client/api.js retries only its explicit read-action allowlist once on network/server failures. Mutations must not be blindly retried. Expected PortalError messages reach clients; unexpected failures return a generic unavailable message and sanitised server diagnostics.

## 5. Data model and imports

Required tabs are exactly Users, Proposals, Completed Reviews and Draft Reviews. No Rankings tab is read. The authoritative required-header definitions are HEADERS inside createDomain in src/domain.js; scripts/check-sheets.js checks them. Preserve exact names and punctuation. Surrounding header whitespace is trimmed; duplicate normalised headings fail.

| Tab | Contents and relationships |
|---|---|
| Users | Email, name, active status, domain, institute and role; login requires one matching active email record. |
| Proposals | Proposal ID, title/link, domain/institute, reviewer assignments, status and related lab links. |
| Draft Reviews | Draft ID, Proposal ID, reviewer email, Answers JSON, revision/status, role and metadata. |
| Completed Reviews | Review ID, Proposal ID, reviewer identity, submitted timestamp, ratings/comments, role/institute and rank metadata. |

Canonical roles are Admin, PIC, LDC and Assistant Reviewer. Numbered LDC labels are accepted for migration. Assignment and dual-role rules are implemented in domain.js; do not infer access solely from frontend visibility.

Current reviews have eight 1–6 ratings plus comments, Form Version and Rating Maximum. Preserve historical scales/legacy answer columns. Imported Review IDs need not be UUIDs, but should be stable, unique and nonempty; imported uniqueness is not enforced. Completed reviews associate by Proposal ID; avoid duplicate final records for a proposal.

Prefer ISO timestamps with explicit timezone, e.g. 2026-10-14T10:15:28.000Z. Convert local time before adding Z. Native Sheets dates use the spreadsheet timezone; slash-formatted plain text is not parsed as a date. Preserve blanks and confirm source timezone. Display formatting uses IST; recognised table timestamps show date-only with a hover timestamp.

Rank, Rank Justification and Rank Updated At live with completed reviews. Rank Order Mode is optional metadata; changed manual ranks write Manual. It is not a runtime auto-ranking setting. See [current features](current-features.md#spreadsheet-imports) for additional import guidance.

## 6. Domain invariants

- Final reviews are read-only. LDC detailed access/downloads are limited to own submissions; PIC is institute-scoped, Admin monitors globally, and assistants can view assigned final reviews without downloading them.
- Draft ownership/reservation and revision checks protect other reviewers' work. Assistant handoff cannot overwrite an existing LDC draft.
- Each reviewer ranks their own reviewed proposals separately in each domain and set. Rank 1 is highest; manual duplicates are rejected. Automatic generation is explicit, sorting the first seven ratings' total descending and Proposal ID ascending. It replaces/saves ranks; reads and final submission do not generate them.
- UI justification edits are staged until Save Rankings. Monitor views cannot edit another person's ranks.
- Admin/PIC pending includes saved drafts while answers stay private. Reviewer-name visibility applies to every authorised View Review user.

## 7. Authentication and email

OTP codes are six digits, valid ten minutes, single use, and stored as HMAC digests bound to email/challenge. New challenges invalidate older ones. Cooldown is 60 seconds, with five attempts per challenge. Request limits are 5/email/hour, 10/IP/15 minutes and 100 globally/hour; verification limits are 15/email/hour and 30/IP/15 minutes. Authenticated requests also have a 180/email/minute limit.

Sessions last two hours in Redis. Production cookies use __Host-vl_session with Secure, HttpOnly, SameSite=Strict and Path=/. Local HTTP uses vl_session. Role switching rotates the session without extending expiry; logout revokes it. User status/role is rechecked. Email OTP is single-factor; unknown accounts receive generic content, but email-delivery timing differences are not eliminated.

Node signs email payloads using HMAC-SHA256, includes a request ID and timestamp, and validates the relay acknowledgement. Apps Script verifies the signature/time window, guards against duplicate delivery and enforces quota/daily limits. It sends OTPs and final-review confirmations; it does not verify login codes or access application data. Follow the [relay setup/update instructions](../apps-script-email/README.md). Saving script editor changes alone does not update the deployed version.

## 8. Consistency, security and limits

Sheets writes are batched with retries disabled. Redis lock ownership is checked before commit. An uncertain write retains its lock for up to four minutes; inspect saved state before retrying. Locks do not coordinate manual spreadsheet edits or another portal writing the same sheet.

The HTTP layer enforces origin, content type, body limits and secure cookies. Security headers restrict framing and script sources. Sheets writes protect against formula injection. Local production serves only compiled assets; private source/configuration and the test inbox are not public application endpoints.

No production performance guarantee follows from fixture tests. Sheets/API quotas, Redis availability, email quotas and Vercel function limits remain operational constraints. No automatic email retry queue exists. PDFKit's built-in fonts have limited non-Latin coverage; validate representative real reviews before release.

## 9. Testing and maintenance

| Command | Purpose |
|---|---|
| npm run lint | ESLint JavaScript/JSX checks. |
| npm test | Node tests covering domain, auth, adapters, relay and server boundaries. |
| npm run build | Node/relay validation and production React bundle. |
| npm run test:ui | Build then Playwright browser workflows against fabricated services. |
| npm run sheets:check | Real configured spreadsheet access/header check. |

No TypeScript typecheck script is configured. Playwright defaults to Edge; PLAYWRIGHT_CHANNEL=chrome selects Chrome. CI installs Chrome. The committed tests/browser/fixtures/original-portal.css reference is module-relative; no sibling Apps Script checkout is needed. Test inbox access exists only in tests/ui-server.js. Never introduce a production fixed OTP or authentication bypass for tests.

Latest recorded execution results and limitations are in [verification.md](verification.md). Documentation changes alone do not establish fresh live verification. When changing workflows, update the browser role guides, this user guide and related tests together; when changing schema/auth/API behaviour, update this technical guide and configuration documentation.

## 10. Deployment and troubleshooting

Vercel configuration builds dist and rewrites /api to api/index.js with a 60-second function budget. Use the repository's documented Other preset, npm ci install and npm run build command; configure Preview/Production separately. Check current platform allowances in the deployment account. The local server's /health only reports that the server is running, not integration health; it is not a separately configured Vercel endpoint.

When changing the canonical domain, confirm its assignment in Vercel, update APP_ORIGIN and redeploy. A hostname change alone does not require replacing the Sheets, Redis or mail-relay credentials. A new relay deployment URL requires updating MAIL_RELAY_URL and redeploying Node.

For PORTAL_SERVER_ERROR, use stage/name and allowlisted code, missingVariable or upstreamStatus. google-sheets-user-lookup narrows investigation to Google authentication, spreadsheet access or Users schema; a TypeError alone does not prove the cause. Do not log OTPs, keys, request bodies or raw upstream responses. Check email relay Executions and quotas for delivery failures.

Before release, run the [deployment acceptance checklist](deployment.md), including real OTP, role access, submissions, rankings, email and PDF checks. Back up data and coordinate writers before cutover. Code rollback does not reverse spreadsheet changes; preserve/reconcile new submissions before restoring data. Actual GitHub/Vercel status and the requested hostname are not verified by this guide.

## 11. Related documentation

- [User Guide](user-guide.md): task instructions for every role.
- [Current features](current-features.md): implemented behaviour and import conventions.
- [Deployment](deployment.md): smoke checks, cutover and rollback.
- [Verification](verification.md): recorded local evidence and external gaps.
- [UI alignment](ui-alignment.md): visual alignment notes.
- [Historical parity report](apps-script-parity-review.md): migration history, not the current release status.

## Proposal Set filter

All proposal dashboards offer All sets, Set A and Set B. Set A matches Proposal IDs beginning with `A_`; Set B matches `B_`. Other IDs appear only under All sets. The User Dashboard is unchanged. Set combines with existing filters and updates proposal counts and monitoring progress. Clear filters resets it. Downloads select from visible rows. In My Rank Dashboard, switching sets preserves edits; Save Rankings saves edits across sets and Generate Rankings still ranks the reviewer’s full list. No spreadsheet column or configuration change is required.

## Summary Dashboard

Admin, LDC and Assistant Reviewer users can open Summary Dashboard to see portal-wide aggregate counts, including across domains and institutes. The Domain-wise Summary and Institute-wise Summary each show Proposals, Experiments, Reviewed Proposals, Pending Proposals, Selected Proposals and Selected Experiments. Set filters use A_/B_ Proposal ID prefixes. Each unique nonempty Proposal ID in Proposals counts as one lab; duplicate IDs fail validation. A completed review or Reviewed proposal status counts as reviewed; all others, including drafts, count as pending. Completed Reviews records with no corresponding Proposals row are excluded. Experiments sum valid nonnegative whole numbers from the optional No. of Experiments column. Missing/invalid values are flagged as incomplete; missing domain/institute labels appear as Not configured. Only aggregate counts are exposed; access to proposal/review details is unchanged. The read-only getSummaryData API returns domains and institutes arrays and validates the active user.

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

Only LDC users can open My Selection Dashboard. LDC sees all their own reviewed proposals, including -, No, On Hold and Yes, and can edit Selected and Remarks there. Admin and PIC have no My Selection Dashboard; they view saved Yes selections in their read-only Selected Proposals cards. Use Set to narrow the list. The columns match Selected Proposals, without Submitted on; PIC’s Selected Proposals card omits Overall Score. LDC can edit Selected and Remarks and save with Save Selections; Admin/PIC are read-only. View Review retains existing role permissions.

Remarks use Add / View/Edit / View dialogs, separately from Rank Justification. Submit in the dialog stages an edit; Save Selections saves it. Cancel discards dialog changes. Clear and submit the text to remove Remarks.

Summary headings are Domain (or Institute), Proposals, Experiments, Reviewed Proposals, Pending Proposals, Selected Proposals and Selected Experiments. PIC status options display Reviewed and Pending.


### Sharing completed reviews within a domain

LDC authors can use *My Workspace*, *My Rank Dashboard*, *My Selection Dashboard* or *Domain Dashboard*, check their own completed reviews, and click *Share*. This grants all other active LDCs in the same domain read-only access, including PDF downloads, irrespective of institute or Set. Recipients use the *Shared Reviews* card in any of these four dashboards, with *View Review* and *Download Selected Reviews*. Set filters narrow the visible list. The *Shared* column shows read-only Yes/No for all rows. Only successful *Share* or *Revoke Sharing* actions on checked reviews update this status. Mixed selections containing another reviewer’s reviews cannot be shared or revoked.

Recipients cannot change the author’s review, rank, selection, remarks or sharing. Sharing does not add assignments or increase Summary counts. Access is checked on each request against current active accounts, LDC roles, proposal domain, original sharing domain and author identity. Revoke blocks future views/downloads; it cannot recall downloaded PDFs or already viewed content. No notification emails are sent.

Optional Completed Reviews columns are created on first share/revoke: Shared With Domain (Yes/No), Shared Domain, Shared By, Sharing Revision. No manual setup or new environment variables are required. saveReviewSharing uses the existing atomic Sheets batch and lock, validates all rows before mutation, and rejects stale revisions. Existing Admin/PIC access remains scoped as before.

### Proposal scrolling and progress totals

`ProposalTable` groups its title and controls in a sticky toolbar. `Table` enables page-following headers by default (`stickyHeader=true`): a scroll/resize listener translates the original `thead` within its horizontal scroller, preserving column widths, sorting and checkbox controls without a duplicate header or an inner vertical scrollbar. ResizeObserver refreshes measurements when content or toolbar wrapping changes; listeners are removed on unmount. Print styles disable the translation. Admin/PIC progress footers sum the rows returned by the filtered API response; reviewer totals represent workloads, not deduplicated proposals.

PIC *Reviewer Progress* includes LDCs assigned to or having submitted a review for the PIC institute’s proposals, regardless of the LDC’s own institute. Counts use the same filtered, institute-owned proposals as *Domain Progress*. LDCs with no assignments or submissions in that filtered set are omitted. Primary Admin, PIC and Assistant Reviewer accounts remain excluded. This does not grant access to proposals belonging to other institutes. No Google Sheets configuration changes are needed.

Ranking tables also keep their list title, action toolbar and column headings visible during normal page scrolling. This applies to LDC *My Rank Dashboard* and Admin/PIC *Rank Dashboard*. The LDC toolbar includes *Ranking Guidelines*, *Generate Rankings* and *Set*. The summary and explanatory text scroll with the page; horizontal scrolling keeps the headings aligned with their columns.

*View Review* shows the current saved Selected status and Remarks. If Selected is - or empty, only the bold label Selected: appears; Yes, No and On Hold remain visible. Downloaded PDFs still show - for an undecided selection. In both outputs, Remarks uses a normal-size bold label with a colon and its value starts on the same line, for example Remarks: None. Rank Justification and Reviewer Comments are separate fields. Only saved values appear; existing downloaded PDFs do not update automatically. Assistant handoff views do not show final-review selection fields.

All on-screen tables use sticky column headings for every role, including progress, directories, summary, assistant tables and submitted ratings. Scroll the page normally; headings stay aligned during horizontal scrolling and stop at the table end. Summary table titles and Set selectors, progress titles and directory table titles also stay visible above their headings. Print/PDF layouts are unchanged.

LDC sharing is available in My Workspace, My Rank Dashboard, My Selection Dashboard and Domain Dashboard. Each has a Shared Reviews card with read-only View Review and PDF downloads. Select your own completed reviews and use Share or Revoke Sharing. Pending/draft proposals and other reviewers’ work cannot be shared by you. Save or discard unsaved ranking/selection edits before changing sharing. My Rank Dashboard and My Selection Dashboard have a Reviewed Proposals card to return to your own work; switching to Shared Reviews preserves unsaved edits. Summary and Assistant dashboards do not include these controls or cards. Admin, PIC and Assistant Reviewer views are unchanged. Shared reviews do not increase personal assignment counts.

Use *Select All* to check eligible reviews in the displayed list and *Clear* to clear those checkboxes. *Clear filters* resets filter choices instead; neither action changes saved ranks, selections or sharing. *Shared Reviews* has the description “Reviews shared by other LDCs in the same domain”. The *Reviewed Proposals* card in My Rank Dashboard and My Selection Dashboard shows count / total (for example 30 / 30); shared reviews are counted separately.

Share is disabled when all checked reviews are already shared. Revoke Sharing is disabled when none are shared. Both actions are available for a mixed selection of your own shared and unshared reviews.

## Dashboard state after refresh

The portal remembers your current dashboard and active card in the same browser tab, separately for each account and role. Saving, sharing and revoking preserve filters, but using *Refresh* or reloading the browser resets all filters. Reloading an open review or review form returns to its dashboard. Unsaved edits and checked rows are not restored after a browser reload; save your work first. If browser storage is unavailable, preferences survive in-app refreshes only.

`client/view-state.js` stores only navigation preferences in sessionStorage under versioned keys scoped by email, active role and dashboard. The role comes from authenticated initial data. An in-memory fallback supports blocked storage. Dashboard restoration is limited to routes available to the current role. Review answers, authentication tokens, checkbox selections and pending rank/selection edits are not persisted by this mechanism.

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
