// Dashboard-by-dashboard role guides. UI names use *italics*.
export const roleGuides={
  "Lab Developer": [
    {
      "title": "*My Experiments*",
      "points": [
        "This page lists the experiments your PIC has assigned to you, with their lab, planned financial year and current status. The cards at the top count them by stage; click a card to show only those experiments.",
        "Click *Update* to move an experiment forward: from Planned to Under Development when you start, and to Under Review when it is ready. Add remarks to say what was done. If changes are required after review, move it back to Under Development.",
        "Only an Admin can mark an experiment Approved or Hosted, and only the PIC or an Admin can defer or shelve it.",
        "Click *History* to see every status change with who made it and when, the developers the experiment has had, and its planned years.",
        "If an experiment is missing or assigned to the wrong person, ask your institute's PIC."
      ]
    }
  ],
  "LDC": [
    {
      "title": "*My Workspace*",
      "points": [
        "*Pending Proposals*: open your unreviewed assignments with *Start Review*. Read the proposal document and any Existing Lab Links before completing the assessment.",
        "*Saved Draft Proposals*: use *Resume Draft* to continue saved work. *Save as Draft* lets you save an incomplete assessment; saving reserves the proposal so another reviewer cannot continue it.",
        "*Reviewed Proposals*: use *View Review* to read your submitted assessments, or select rows to download or share them. Selected and Remarks are edited in *My Selection Dashboard*, not in this card.",
        "*Selected Proposals*: view your reviewed proposals whose saved Selected choice is Yes. This card is read-only; it also shows saved Remarks.",
        "*Shared Reviews*: read reviews shared by other active LDCs in your domain. Use *View Review* or *Download Selected Reviews*. These are read-only and do not become your assignments.",
        "To submit a final review, answer all eight rating questions from 1 to 6. Comments are optional. Check your answers before submitting: a final review cannot be edited.",
        "The compact *Set* filter is at the right of the table action row."
      ]
    },
    {
      "title": "*My Rank Dashboard*",
      "points": [
        "*Reviewed Proposals*: rank only proposals whose final review you submitted in your domain. Newly completed reviews start unranked. Rank 1 is the highest priority.",
        "Read *Ranking Guidelines*. Each reviewer has a separate list within each domain and set, so Set A and Set B can both start at Rank 1. Do not repeat a rank within the same list.",
        "Choose ranks manually, then click *Save Rankings*. Choose - (Unranked) and save to remove a rank. Filtering changes visibility without discarding edits; saving includes edits across sets.",
        "*Generate Rankings* replaces and immediately saves ranks independently for each set, ordered by overall score descending and Proposal ID ascending for ties. Overall Score totals the first seven criteria, out of 42; the eighth overall rating is separate. Existing justifications remain.",
        "For Justification, click *Add* or *View/Edit*, enter your explanation and click *Submit* in the popup. Then click *Save Rankings* to save it. Clear the text and save to remove it.",
        "*Shared Reviews*: read reviews shared by other active LDCs in your domain. Use *View Review* or *Download Selected Reviews*. These are read-only and do not become your assignments.",
        "Use *Set* beside *Generate Rankings*. Switching between *Reviewed Proposals* and *Shared Reviews* preserves pending edits. Imported duplicate or out-of-range ranks may appear unranked; ask the administrator to check conflicting entries."
      ]
    },
    {
      "title": "*My Selection Dashboard*",
      "points": [
        "*Reviewed Proposals*: see all your completed reviews, including Yes, No, On Hold and undecided (-) choices. This is where you edit Selected and Remarks.",
        "Use Reviewed Proposals to edit Selected and Remarks. Shared By Me lists reviews you shared; Shared with Me lists read-only reviews shared by other LDCs. Experiments, Overall Score and Justification are omitted here. Choose Yes, No, On Hold or - in Selected, then click *Save Selections*. Saved Yes choices appear in the *Selected Proposals* cards. Saving another choice removes the proposal from those cards.",
        "For Remarks, click *Add* or *View/Edit*. Click *Submit* in the popup, then *Save Selections* to save. Remarks are optional and separate from Rank Justification. Clear and submit the text to remove a remark; cancelling the popup discards its changes.",
        "*Shared Reviews*: read reviews shared by other active LDCs in your domain. Use *View Review* or *Download Selected Reviews*. These are read-only and do not become your assignments.",
        "Use *Set* to narrow the list. Switching cards preserves pending edits. Save your changes before sharing or leaving."
      ]
    },
    {
      "title": "*Domain Dashboard*",
      "points": [
        "*Reviewed Proposals*: monitor completed reviews, reviewer ranks and saved Selected choices across your domain. Selected is read-only here.",
        "*Pending Proposals*: see proposals still awaiting a final review, including proposals with saved drafts. Private draft answers are not shown.",
        "*Ranked Proposals*: inspect saved ranks and justifications. To change your own ranks, go to *My Rank Dashboard*.",
        "*Selected Proposals*: see domain proposals with saved Yes choices, experiment counts, filtered experiment totals and read-only Remarks. This card does not offer *View Review*.",
        "*Shared Reviews*: read reviews shared by other active LDCs in your domain. Use *View Review* or *Download Selected Reviews*. These are read-only and do not become your assignments.",
        "Use *Set* at the right of the table action row. Other reviewers’ assessment details remain private unless shared; completion and ranking information does not grant review access."
      ]
    },
    {
      "title": "*Summary Dashboard*",
      "points": [
        "Domain-wise Summary shows only your configured domain, with Status, Proposals and Experiments columns.",
        "Rows show Submitted, Selected, On Hold, Not Selected and Selection Pending. Submitted includes every proposal in your domain; Selection Pending includes proposals without a saved Yes, No or On Hold decision.",
        "Use Set to filter this table. Missing experiment counts are marked incomplete."
      ]
    },
    {
      "title": "*My Assistant Reviewers Dashboard*",
      "points": [
        "This is the last dashboard tab when assistant assignments are available. Use its table to track assistant submissions; it has no sharing card or sharing actions.",
        "*Review Draft* opens the assistant’s submitted answers as your draft. Check and edit them, then submit the final assessment. You remain responsible for the final review.",
        "Use *View Review* when the final review is available. The compact *Set* filter sits at the right above the table."
      ]
    },
    {
      "title": "Sharing your completed reviews",
      "points": [
        "In *My Workspace*, *My Rank Dashboard*, *My Selection Dashboard* or *Domain Dashboard*, check your own completed reviews and click *Share*. All other active LDCs in the same domain receive read-only review and PDF access.",
        "You can share only final reviews you submitted. Pending proposals, drafts and another reviewer’s work cannot be shared by you. Sharing does not change assignments or summary totals, and sends no notification email.",
        "The read-only Shared column shows Yes or No. *Share* is disabled when all checked reviews are already shared; *Revoke Sharing* is disabled when none are shared. Both are available for a mixed selection of your own reviews.",
        "Click *Revoke Sharing* on your checked shared reviews to stop future recipient views and downloads. Previously viewed content and downloaded PDFs cannot be recalled. Save or discard pending rank or selection edits before changing sharing.",
        "Sharing is not available in *Summary Dashboard* or *My Assistant Reviewers Dashboard*. If you also have PIC access, save your work before changing *Active Role*."
      ]
    },
    {
      "title": "Downloading reviews",
      "points": [
        "Check eligible reviews, then click *Download Selected Reviews*. *Select All* checks eligible visible rows; *Clear* clears those checkboxes without changing saved selections, ranks or sharing.",
        "Each review downloads as a separate PDF. Allow multiple downloads if your browser asks, or use the individual filename links shown after downloading."
      ]
    },
    {
      "title": "Reading completed reviews",
      "points": [
        "*View Review* shows the reviewer name, numbered ratings, comments and saved rank, justification, Selected status and Remarks when available. Submitted final reviews cannot be edited.",
        "If Selected is - or empty, the on-screen Selected label is blank. Yes, No and On Hold are shown as saved. PDFs retain - for an undecided choice. Empty Remarks appears as None.",
        "Rank Justification, Remarks and Reviewer Comments are separate fields. Only saved values appear; a previously downloaded PDF does not update when the saved record changes."
      ]
    },
    {
      "title": "Filters, scrolling and returning to your work",
      "points": [
        "Use *Set* to show Set A (Proposal IDs beginning A_), Set B (beginning B_) or All sets. IDs without either prefix appear under All sets only. Use *Clear filters*, where available, to reset filters.",
        "Click a card to open its list. Card counts and totals may change with the filters. Click sortable column headings to change the row order.",
        "Scroll normally: table headings stay visible until the end of the table. On a small screen, scroll wide tables sideways to see more columns. Hover over a date to see its timestamp.",
        "Use *Refresh* to load the latest saved data. Your dashboard and active card are remembered in the same tab, separately for each account and role. Filters reset to All when you use Refresh or reload the browser.",
        "Save before refreshing, switching roles or leaving. Unsaved edits and checked rows are not restored after browser reload. Reloading an open review or form returns to its dashboard. If browser storage is blocked, preferences survive in-app refreshes only."
      ]
    },
    {
      "title": "Sign in and get help",
      "points": [
        "Use your registered, active email address and click *Send verification code*. Check your inbox and spam folder, enter the latest six-digit code in the same tab, then click *Verify and sign in*.",
        "Codes expire after ten minutes. Wait for the resend countdown before requesting another code. Use *Use another email* if you entered the wrong address.",
        "If your session expires while editing, keep the tab open and sign in with the same account to recover available in-memory work. Closing or reloading the tab loses unsaved edits.",
        "If a save cannot be confirmed, use *Refresh* and check the saved result before trying again. If a proposal is reserved or your edit is outdated, coordinate with the assigned reviewer.",
        "For a missing proposal or role, ask the administrator to check your account and assignments. Use *Help* or email support@vlabs.ac.in or manager.iitdelhi@gmail.com with the error and action you were performing. Never share OTPs. Select *Sign out* when finished."
      ]
    }
  ],
  "Assistant Reviewer": [
    {
      "title": "*My Workspace*",
      "points": [
        "*Assigned Proposals*: open an assigned proposal with *Start Review*. Read the proposal and any Existing Lab Links, then fill in your assessment.",
        "*Draft Proposals*: use *Resume Draft* to continue. Use *Save as Draft* whenever you need to save incomplete work.",
        "*Submitted to LDC*: use *View Submitted Review* to read the assessment you handed off. After the LDC finalises it, use *View Final Review* to read the final review.",
        "When ready, click *Submit to LDC*. You cannot edit after handoff. If an LDC draft already exists, handoff is blocked; contact the LDC to coordinate.",
        "Your handoff is not the final proposal review. The LDC checks your answers and submits the final assessment. Assistants cannot edit final selections or rankings, share reviews or download final-review PDFs.",
        "Use *Set* to narrow your assignments, or *Clear filters* to restore the list."
      ]
    },
    {
      "title": "*Summary Dashboard*",
      "points": [
        "*Domain-wise Summary*: compare proposal and experiment totals across domains.",
        "*Institute-wise Summary*: compare the same totals across institutes. Both tables show portal-wide totals for LDC and Assistant Reviewer users.",
        "Each table shows Proposals, Experiments, Reviewed Proposals, Pending Proposals, Selected Proposals, Selected Experiments, On Hold Proposals, On Hold Experiments, Not Selected Proposals and Not Selected Experiments, followed by a Total row.",
        "Use the *Set* filter beside either table heading. Each filter works independently: changing one updates only that table and its Total row. Choose All sets to reset that table.",
        "Selected totals count saved Yes choices, Not Selected counts saved No choices, and On Hold counts saved On Hold choices. Undecided (-) choices belong to none of these three groups. Pending includes drafts. Missing or invalid experiment counts are marked incomplete. These totals do not grant access to private reviews."
      ]
    },
    {
      "title": "Reading completed reviews",
      "points": [
        "*View Review* shows the reviewer name, numbered ratings, comments and saved rank, justification, Selected status and Remarks when available. Submitted final reviews cannot be edited.",
        "If Selected is - or empty, the on-screen Selected label is blank. Yes, No and On Hold are shown as saved. PDFs retain - for an undecided choice. Empty Remarks appears as None.",
        "Rank Justification, Remarks and Reviewer Comments are separate fields. Only saved values appear; a previously downloaded PDF does not update when the saved record changes."
      ]
    },
    {
      "title": "Filters, scrolling and returning to your work",
      "points": [
        "Use *Set* to show Set A (Proposal IDs beginning A_), Set B (beginning B_) or All sets. IDs without either prefix appear under All sets only. Use *Clear filters*, where available, to reset filters.",
        "Click a card to open its list. Card counts and totals may change with the filters. Click sortable column headings to change the row order.",
        "Scroll normally: table headings stay visible until the end of the table. On a small screen, scroll wide tables sideways to see more columns. Hover over a date to see its timestamp.",
        "Use *Refresh* to load the latest saved data. Your dashboard and active card are remembered in the same tab, separately for each account and role. Filters reset to All when you use Refresh or reload the browser.",
        "Save before refreshing, switching roles or leaving. Unsaved edits and checked rows are not restored after browser reload. Reloading an open review or form returns to its dashboard. If browser storage is blocked, preferences survive in-app refreshes only."
      ]
    },
    {
      "title": "Sign in and get help",
      "points": [
        "Use your registered, active email address and click *Send verification code*. Check your inbox and spam folder, enter the latest six-digit code in the same tab, then click *Verify and sign in*.",
        "Codes expire after ten minutes. Wait for the resend countdown before requesting another code. Use *Use another email* if you entered the wrong address.",
        "If your session expires while editing, keep the tab open and sign in with the same account to recover available in-memory work. Closing or reloading the tab loses unsaved edits.",
        "If a save cannot be confirmed, use *Refresh* and check the saved result before trying again. If a proposal is reserved or your edit is outdated, coordinate with the assigned reviewer.",
        "For a missing proposal or role, ask the administrator to check your account and assignments. Use *Help* or email support@vlabs.ac.in or manager.iitdelhi@gmail.com with the error and action you were performing. Never share OTPs. Select *Sign out* when finished."
      ]
    }
  ],
  "Admin": [
    {
      "title": "*Review Dashboard*",
      "points": [
        "*Reviewed Proposals*: inspect completed assessments with View Review and download eligible reviews. Selection monitoring is available in Selection Dashboard.",
        "*Pending Proposals*: monitor proposals awaiting final review, including saved drafts. Draft answers remain private.",
        "Open *Selection Dashboard* for Selected Proposals, On Hold Proposals, Not Selected Proposals and Selection Pending Proposals. Its read-only table shows proposal details, experiment counts, reviewer, institute, selection status and remarks. Use Domain, Institute, Reviewer, Set and checkbox Selection Status filters.",
        "Use *Domain*, *Institute* and *Reviewer* filters together with the compact *Set* selector at the right of the table toolbar. *Clear filters* restores the full list. Selecting a *Domain* limits *Institute* and *Reviewer* options to that domain. A choice that no longer applies resets to All; compatible choices remain selected. Choosing All domains restores all options.",
        "*Domain Progress*: check reviewed and pending counts by domain. The Total row follows the active filters."
      ]
    },
    {
      "title": "*Selection Dashboard*",
      "points": [
        "*Selected Proposals*: monitor saved Yes decisions. *On Hold Proposals* and *Not Selected Proposals* show saved On Hold and No decisions.",
        "*Selection Pending Proposals*: see proposals without a saved decision, including proposals awaiting review.",
        "The read-only table shows proposal ID, name, experiments, reviewer, institute, selection status and remarks. It has no Domain Progress table.",
        "Use Domain, Institute, Reviewer and Set filters. Open Selection Status to combine multiple decisions; All shows every decision category. Filter options are alphabetical."
      ]
    },
    {
      "title": "*Reviewer Dashboard*",
      "points": [
        "Use the *Reviewer Progress* table to monitor each reviewer’s Domain, Assigned, Pending and Reviewed counts, alongside Ranked, Selected, Not Selected and On Hold. Reviewers appear in alphabetical order.",
        "*Reviewer Progress*: check assigned, open and submitted workloads. Totals can count one proposal more than once when it has multiple reviewers. Accounts with primary roles Admin, PIC or Assistant Reviewer are excluded; an LDC with a secondary PIC role can appear.",
        "Ranked counts submitted reviews with a valid saved rank. Selected counts submitted reviews with Selected saved as Yes; No, On Hold and undecided choices do not count.",
        "Use *Domain*, *Institute*, *Reviewer* and *Set* filters. The Total row follows these filters; *Clear filters* restores the full list. Filters reset to All after refresh or browser reload.",
        "This dashboard is available only to Admin users. PIC users retain *Reviewer Progress* in *PIC Dashboard*. The Admin *Proposal Dashboard* has been removed."
      ]
    },
    {
      "title": "*Rank Dashboard*",
      "points": [
        "*Ranked Proposals*: view saved rankings for all institutes. Use *View Review* and the justification *View* control to inspect supporting information.",
        "*Unranked Proposals*: view completed reviews that do not have a valid saved rank. These are reviewed proposals, not pending reviews.",
        "Each reviewer has a separate ranking list within each domain and set. Rank / Reviewer Total compares the rank with that reviewer’s reviewed proposals in the same domain and set, including other institutes. This dashboard is read-only.",
        "Use the available filters and *Set* to narrow the list. Download eligible completed reviews with *Download Selected Reviews*."
      ]
    },
    {
      "title": "*User Dashboard*",
      "points": [
        "Use the *Users & roles* table to check names, email addresses, institutes, roles and account status.",
        "Filter by *Domain*, *Institutes*, *Roles* or *Status*. Use *Clear filters* to restore the list. This dashboard has no *Set* filter.",
        "This table is read-only. User accounts, roles and proposal assignments are maintained in Google Sheets by the administrator/developer."
      ]
    },
    {
      "title": "*Domain Summary* and *Institute Summary*",
      "points": [
        "Open Domain Summary or Institute Summary to compare portal-wide totals grouped by domain or institute.",
        "Each page has separate Proposals and Experiments tables showing Total, Selected, Not Selected and On Hold counts, followed by a Total row.",
        "Each table has its own Set filter beside its heading. Changing one leaves the other table unchanged. Selected counts saved Yes choices, Not Selected counts saved No choices, and On Hold counts saved On Hold choices. Selection Pending counts proposals without a recorded Yes, No or On Hold decision.",
        "Missing or invalid experiment counts are marked incomplete. These summaries do not grant access to private reviews."
      ]
    },
    {
      "title": "Downloading reviews",
      "points": [
        "Check eligible reviews, then click *Download Selected Reviews*. *Select All* checks eligible visible rows; *Clear* clears those checkboxes without changing saved selections, ranks or sharing.",
        "Each review downloads as a separate PDF. Allow multiple downloads if your browser asks, or use the individual filename links shown after downloading."
      ]
    },
    {
      "title": "Review-view downloads",
      "points": [
        "Inside *View Review*, you can also use *Download Review PDF*. Admin access monitors saved selections and rankings; it does not edit an LDC’s selections, remarks or ranks."
      ]
    },
    {
      "title": "Reading completed reviews",
      "points": [
        "*View Review* shows the reviewer name, numbered ratings, comments and saved rank, justification, Selected status and Remarks when available. Submitted final reviews cannot be edited.",
        "If Selected is - or empty, the on-screen Selected label is blank. Yes, No and On Hold are shown as saved. PDFs retain - for an undecided choice. Empty Remarks appears as None.",
        "Rank Justification, Remarks and Reviewer Comments are separate fields. Only saved values appear; a previously downloaded PDF does not update when the saved record changes."
      ]
    },
    {
      "title": "Filters, scrolling and returning to your work",
      "points": [
        "Use *Set* to show Set A (Proposal IDs beginning A_), Set B (beginning B_) or All sets. IDs without either prefix appear under All sets only. Use *Clear filters*, where available, to reset filters.",
        "Click a card to open its list. Card counts and totals may change with the filters. Click sortable column headings to change the row order.",
        "Scroll normally: table headings stay visible until the end of the table. On a small screen, scroll wide tables sideways to see more columns. Hover over a date to see its timestamp.",
        "Use *Refresh* to load the latest saved data. Your dashboard and active card are remembered in the same tab, separately for each account and role. Filters reset to All when you use Refresh or reload the browser.",
        "Save before refreshing, switching roles or leaving. Unsaved edits and checked rows are not restored after browser reload. Reloading an open review or form returns to its dashboard. If browser storage is blocked, preferences survive in-app refreshes only."
      ]
    },
    {
      "title": "Sign in and get help",
      "points": [
        "Use your registered, active email address and click *Send verification code*. Check your inbox and spam folder, enter the latest six-digit code in the same tab, then click *Verify and sign in*.",
        "Codes expire after ten minutes. Wait for the resend countdown before requesting another code. Use *Use another email* if you entered the wrong address.",
        "If your session expires while editing, keep the tab open and sign in with the same account to recover available in-memory work. Closing or reloading the tab loses unsaved edits.",
        "If a save cannot be confirmed, use *Refresh* and check the saved result before trying again. If a proposal is reserved or your edit is outdated, coordinate with the assigned reviewer.",
        "For a missing proposal or role, ask the administrator to check your account and assignments. Use *Help* or email support@vlabs.ac.in or manager.iitdelhi@gmail.com with the error and action you were performing. Never share OTPs. Select *Sign out* when finished."
      ]
    }
  ],
  "PIC": [
    {
      "title": "*PIC Dashboard*",
      "points": [
        "This dashboard shows proposals belonging to your configured institute. If you also have LDC access, choose PIC under *Active Role*.",
        "*Reviewed Proposals*: use *View Review* to read submitted assessments and reviewer names, or download eligible reviews. The Selected column shows saved choices. Use *Selection Status* beside *Set* to select one or more of Selected (Yes), Not Selected (No), On Hold and Pending (-), or All. Open the Selection Status dropdown and check multiple options. Choose All to reset. This filter is shown only in this card.",
        "*Pending Proposals*: monitor institute proposals awaiting a final review. Drafts count as pending, but their answers remain private.",
        "*Selected Proposals*: view institute proposals with saved Yes choices and read-only Remarks. Overall Score is hidden for PIC. There is no *My Selection Dashboard* for PIC.",
        "Use *Domain* and *Status* in the top filter panel. The compact *Set* filter is at the right of the proposal-table toolbar, like Admin. *Clear filters* restores the institute list. Institute and Reviewer filters are not shown.",
        "*Domain Progress*: check reviewed and pending counts by domain. The Total row follows the active filters.",
        "*Reviewer Progress*: check assigned, open and submitted workloads. Totals can count one proposal more than once when it has multiple reviewers. Accounts with primary roles Admin, PIC or Assistant Reviewer are excluded; an LDC with a secondary PIC role can appear.",
        "*Reviewer Progress* includes LDCs assigned to or having submitted reviews for your institute’s filtered proposals, even when the LDC belongs to another institute. LDCs with no assignments or submissions in that filtered list are omitted."
      ]
    },
    {
      "title": "*Summary Dashboard*",
      "points": [
        "*Institute Summary*: view five rows—Submitted, Selected, On Hold, Not Selected and Selection Pending—with proposal and experiment counts for your institute. Submitted means all institute proposals, including pending reviews and undecided selections.",
        "*Domain-wise Summary*: see the same four rows grouped under each domain. The domain name appears at the start of its group to keep the table compact.",
        "Selected counts saved Yes choices, On Hold counts saved On Hold choices, and Not Selected counts saved No choices. Selection Pending counts blank, - or unrecognized selections, including proposals awaiting review. Submitted equals Selected + On Hold + Not Selected + Selection Pending.",
        "Experiments are summed from the proposals in each row: two selected proposals with 8 and 10 experiments show 18. Missing or invalid experiment counts are flagged as incomplete.",
        "Open *Summary Dashboard* for both tables. Its *Domain* and *Set* filters apply to both summaries independently of PIC Dashboard filters. Other institutes are excluded. Proposal cards, *Domain Progress* and *Reviewer Progress* remain on *PIC Dashboard*."
      ]
    },
    {
      "title": "*Rank Dashboard*",
      "points": [
        "*Ranked Proposals*: view saved rankings for your institute. Use *View Review*, *View Proposal* and the justification *View* control to inspect supporting information.",
        "*Unranked Proposals*: view completed reviews that do not have a valid saved rank. These are reviewed proposals, not pending reviews.",
        "Each reviewer has a separate ranking list within each domain and set. Rank / Reviewer Total compares the rank with that reviewer’s reviewed proposals in the same domain and set, including other institutes. This dashboard is read-only.",
        "Use the available filters and *Set* to narrow the list. Download eligible completed reviews with *Download Selected Reviews*."
      ]
    },
    {
      "title": "Downloading reviews",
      "points": [
        "Check eligible reviews, then click *Download Selected Reviews*. *Select All* checks eligible visible rows; *Clear* clears those checkboxes without changing saved selections, ranks or sharing.",
        "Each review downloads as a separate PDF. Allow multiple downloads if your browser asks, or use the individual filename links shown after downloading."
      ]
    },
    {
      "title": "Review-view downloads and roles",
      "points": [
        "Inside *View Review*, you can also use *Download Review PDF*. PIC dashboards are read-only.",
        "If you also have the LDC role, switch *Active Role* to LDC to review assigned proposals or edit your own ranks and selections. Save changes before switching."
      ]
    },
    {
      "title": "Reading completed reviews",
      "points": [
        "*View Review* shows the reviewer name, numbered ratings, comments and saved rank, justification, Selected status and Remarks when available. Submitted final reviews cannot be edited.",
        "If Selected is - or empty, the on-screen Selected label is blank. Yes, No and On Hold are shown as saved. PDFs retain - for an undecided choice. Empty Remarks appears as None.",
        "Rank Justification, Remarks and Reviewer Comments are separate fields. Only saved values appear; a previously downloaded PDF does not update when the saved record changes."
      ]
    },
    {
      "title": "Filters, scrolling and returning to your work",
      "points": [
        "Use *Set* to show Set A (Proposal IDs beginning A_), Set B (beginning B_) or All sets. IDs without either prefix appear under All sets only. Use *Clear filters*, where available, to reset filters.",
        "Click a card to open its list. Card counts and totals may change with the filters. Click sortable column headings to change the row order.",
        "Scroll normally: table headings stay visible until the end of the table. On a small screen, scroll wide tables sideways to see more columns. Hover over a date to see its timestamp.",
        "Use *Refresh* to load the latest saved data. Your dashboard and active card are remembered in the same tab, separately for each account and role. Filters reset to All when you use Refresh or reload the browser.",
        "Save before refreshing, switching roles or leaving. Unsaved edits and checked rows are not restored after browser reload. Reloading an open review or form returns to its dashboard. If browser storage is blocked, preferences survive in-app refreshes only."
      ]
    },
    {
      "title": "Sign in and get help",
      "points": [
        "Use your registered, active email address and click *Send verification code*. Check your inbox and spam folder, enter the latest six-digit code in the same tab, then click *Verify and sign in*.",
        "Codes expire after ten minutes. Wait for the resend countdown before requesting another code. Use *Use another email* if you entered the wrong address.",
        "If your session expires while editing, keep the tab open and sign in with the same account to recover available in-memory work. Closing or reloading the tab loses unsaved edits.",
        "If a save cannot be confirmed, use *Refresh* and check the saved result before trying again. If a proposal is reserved or your edit is outdated, coordinate with the assigned reviewer.",
        "For a missing proposal or role, ask the administrator to check your account and assignments. Use *Help* or email support@vlabs.ac.in or manager.iitdelhi@gmail.com with the error and action you were performing. Never share OTPs. Select *Sign out* when finished."
      ]
    }
  ]
};

// Development Tracking pages, shown in the PIC and Admin guides.
const developmentGuide={
  "PIC": [
    "*Lab Planning*: your institute's selected labs, with their status. Click *Plan* to plan the whole lab or chosen experiments, each with a financial year and an optional start date. *Save draft* keeps your work; *Submit for approval* sends it to the Admin. If the Admin returns it, their remarks show at the top; change the plan and submit again.",
    "An experiment already planned can be planned again for a later year only when it is Planned, Deferred or Shelved, and only with a reason. Its earlier year is kept.",
    "*Progress* on a lab's page: *Update* moves one experiment; tick several and choose *Move selected to* to update them together after a preview. Deferring or shelving needs a reason. *History* shows every change.",
    "*Developers*: give Lab Developer access to people of your institute, then choose each experiment's developer on the lab's page. A developer with experiments cannot lose access until they are reassigned."
  ],
  "Admin": [
    "*Lab Planning*, *Developers* and *Progress* work as for a PIC, for every institute.",
    "*Plan Approvals*: approve a submitted plan, or return it with remarks. Approval can be switched off, so that plans take effect when submitted; it cannot be switched off while plans are waiting.",
    "*Allowed Labs*: let a lab that was not selected into development, with the reason. The permission can be withdrawn until the lab has a plan.",
    "Only an Admin marks an experiment Approved or Hosted; Hosted needs the hosted link.",
    "*Release*: choose who can see Development Tracking: Admins only, chosen pilot institutes, or every institute. Switching it off hides the pages and keeps all data."
  ]
};
for(const [role,points] of Object.entries(developmentGuide))if(roleGuides[role])roleGuides[role].push({title:'*Development Tracking*',points});
