// Saving through PostgreSQL must behave exactly like saving to the Google Sheet.
// Every step below runs on both: the in-memory sheet the other tests use, and PostgreSQL
// with the access rules on. After each step the answers, and every read screen for every
// user and role, must match.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runImport } from '../scripts/db-import.js';
import { compareReads, sameResult } from '../scripts/db-compare.js';
import { buildImport } from '../src/db/import-workbook.js';
import { PostgresData, TAB_HEADERS } from '../src/postgres.js';
import { DATA_SHEETS, Portal } from '../src/service.js';
import { settings, payload } from './fixtures.js';
import { SheetSnapshot } from '../src/sheets.js';
import { database, portalPool } from './db-fixtures.js';

const CSE = 'Computer Science & Engineering';
// IDs, revision tokens and times are made separately on each side, so they are not compared.
const IGNORE = /(version|revision|reviewid|draftid|updatedat|submittedat|order|base64|sessionexpires)$/i;
const LDC = { email: 'ldc@example.com', activeRole: 'LDC' }, OTHER = { email: 'other@example.com', activeRole: 'LDC' };
const ADMIN = { email: 'admin@example.com', activeRole: 'Admin' }, ASSISTANT = { email: 'assistant@example.com', activeRole: 'Assistant Reviewer' };
const ratings = { clarity: 5, academicRelevance: 6, pedagogicalNeed: 5, quality: 4, experimentDesign: 5, jobRelevance: 6, userExperience: 5, overallRating: 6 };

function proposal(set, id, lab, institute, count, ldc, assistant = '') {
  const row = { Set: `Set ${set}`, 'Proposal ID': id, Domain: CSE, 'Lab/Proposal Name': lab, 'Institute Name': institute, 'No. of Experiments': count,
    'Proposal Link': `https://example.com/${id}`, 'Assigned LDC': ldc, 'Assistant Reviewer': assistant };
  return TAB_HEADERS.Proposals.map(header => row[header] ?? '');
}

function tabs() {
  return {
    Users: [TAB_HEADERS.Users,
      [1, 'Reviewer One', 'ldc@example.com', 'IITD', CSE, 'Active', 'LDC', 'PIC'],
      [2, 'Other Reviewer', 'other@example.com', 'IITB', CSE, 'Active', 'LDC', ''],
      [3, 'Admin Person', 'admin@example.com', 'DEI', 'Not Applicable', 'Active', 'Admin', ''],
      [4, 'Assistant One', 'assistant@example.com', 'IITD', CSE, 'Active', 'Assistant Reviewer', '']],
    Proposals: [TAB_HEADERS.Proposals,
      proposal('A', 'A_CSE01', 'Lab One', 'IITD', 1, 'Reviewer One', 'Assistant One'),
      proposal('A', 'A_CSE02', 'Lab Two', 'IITB', 1, 'Reviewer One'),
      proposal('A', 'A_CSE03', '=Lab Three', 'IITD', 1, 'Reviewer One'),
      proposal('B', 'B_CSE01', 'Lab Four', 'IITD', 1, 'Reviewer One'),
      proposal('A', 'A_CSE04', 'Lab Five', 'IITB', 1, 'Other Reviewer')],
    'Completed Reviews': [TAB_HEADERS['Completed Reviews']],
    'Draft Reviews': [TAB_HEADERS['Draft Reviews']],
    'Dropdown-lists': [['Domain', 'Institute', 'Institute Full Name'], [CSE, 'IITD', 'IIT Delhi'], ['Not Applicable', 'IITB', 'IIT Bombay'], ['', 'DEI', 'Dayalbagh']],
    'Proposal Experiments': [['Proposal ID', 'Number of experiments', 'List of experiments', 'Proposer Name(s)', 'Proposer Email(s)', 'Proposer Phone(s)'],
      ...['A_CSE01', 'A_CSE02', 'A_CSE03', 'B_CSE01', 'A_CSE04'].map(id => [id, 1, '1. Experiment', 'Dr. Asha Rao', 'asha@example.com', ''])]
  };
}

// The portal as it ran on the Google Sheet: the same rules, saving straight into the tabs.
// Saved values are kept as the sheet showed them: dates as ISO text, text without the
// apostrophe that stops a spreadsheet from running it as a formula.
class SheetTwin {
  constructor(tables) { this.tables = structuredClone(tables); }
  snapshot(names) { return new SheetSnapshot(payload(Object.fromEntries(names.map(name => [name, this.tables[name]])))); }
  async withSnapshot(_session, names, write, fn) {
    const db = this.snapshot(names), result = await fn(db);
    if (write) for (const name of names) {
      this.tables[name] = db.getSheetByName(name).values.map(row => Array.from(row || [], value =>
        value instanceof Date ? value.toISOString() : typeof value === 'string' ? value.replace(/^'(?=\s*[=+@-])/, '') : value ?? ''));
    }
    return result;
  }
}

async function twins() {
  const start = tabs();
  const sheets = new SheetTwin(start);
  const { db, client } = await database();
  const built = buildImport({ getSheetByName: name => start[name] ? { values: start[name], cells: [] } : null });
  assert.deepEqual(built.problems, []);
  await runImport(client, built, { commit: true, log: () => {} });
  const data = new PostgresData({}, portalPool(db));
  const portal = source => new Portal(settings, source, null, async () => {});
  return { db, sheets, data, sheetPortal: portal(sheets), databasePortal: portal(data) };
}

// Runs one action on both sides and checks the answers and every screen afterwards.
// data can be a function of the side ('sheet' or 'db'), for version tokens each side made.
async function both(t, action, data, session) {
  const outcome = async (portal, side) => {
    const value = typeof data === 'function' ? data(side) : data;
    try { return { ok: await portal.execute(action, ['cookie', ...(value === undefined ? [] : [value])], { ...session, expiresAt: Date.now() + 3600000 }) }; }
    catch (error) { return { error: error.message, status: error.status }; }
  };
  const [sheet, db] = [await outcome(t.sheetPortal, 'sheet'), await outcome(t.databasePortal, 'db')];
  if (process.env.SHOW_STEPS) console.log(action, session.email, JSON.stringify(sheet).slice(0, 160));
  assert.deepEqual(sameResult(sheet, db, IGNORE), [], `${action} answered differently`);
  const report = await compareReads(t.sheets.snapshot(DATA_SHEETS), session => t.data.snapshot(DATA_SHEETS, session), { sampleSize: 10, ignore: IGNORE });
  assert.deepEqual(report.mismatches, [], `screens differ after ${action}`);
  return { sheet: sheet.ok, db: db.ok, error: sheet.error };
}

test('every save gives the same result in PostgreSQL as in the sheet, step by step', async () => {
  const t = await twins();
  // Assistant: private draft, then hand-off to the LDC.
  const own = await both(t, 'saveDraft', { proposalId: 'A_CSE01', draftVersion: '', ...ratings, quality: '' }, ASSISTANT);
  await both(t, 'saveDraft', { proposalId: 'A_CSE01', draftVersion: 'stale', ...ratings }, ASSISTANT);
  await both(t, 'submitToLdc', side => ({ proposalId: 'A_CSE01', draftVersion: own[side].version, ...ratings }), ASSISTANT);
  await both(t, 'saveDraft', side => ({ proposalId: 'A_CSE01', draftVersion: own[side].version, ...ratings }), ASSISTANT);
  // LDC: opens the handed-off draft, saves, submits; a retry is recognised.
  const opened = await both(t, 'getProposal', 'A_CSE01', LDC);
  await both(t, 'saveDraft', { proposalId: 'A_CSE02', draftVersion: '', ...ratings }, OTHER);
  const comment = { reviewerComments: '-starts like a formula' };
  const saved = await both(t, 'saveDraft', side => ({ proposalId: 'A_CSE01', draftVersion: opened[side].draft.version, ...ratings, ...comment }), LDC);
  await both(t, 'submitReview', side => ({ proposalId: 'A_CSE01', draftVersion: saved[side].version, ...ratings, ...comment }), LDC);
  await both(t, 'submitReview', side => ({ proposalId: 'A_CSE01', draftVersion: saved[side].version, ...ratings, ...comment }), LDC);
  await both(t, 'getReview', 'A_CSE01', LDC);
  // A draft of the LDC's own, then direct submissions without a draft, in both sets.
  await both(t, 'saveDraft', { proposalId: 'A_CSE02', draftVersion: '', ...ratings, clarity: 6 }, LDC);
  const second = await both(t, 'getProposal', 'A_CSE02', LDC);
  await both(t, 'submitReview', side => ({ proposalId: 'A_CSE02', draftVersion: second[side].draft?.version ?? '', ...ratings, clarity: 6 }), LDC);
  await both(t, 'submitReview', { proposalId: 'A_CSE03', draftVersion: '', ...ratings, quality: 2 }, LDC);
  await both(t, 'submitReview', { proposalId: 'B_CSE01', draftVersion: '', ...ratings }, LDC);
  await both(t, 'submitReview', { proposalId: 'A_CSE04', draftVersion: '', ...ratings }, LDC);
  await both(t, 'submitReview', { proposalId: 'A_CSE04', draftVersion: '', ...ratings }, OTHER);
  // Rankings: automatic, then a manual change with a justification, then a stale save.
  await both(t, 'autoRankProposals', undefined, LDC);
  const ranking = await both(t, 'getRankingData', undefined, LDC);
  const change = side => ({ version: ranking[side].version, proposalSetVersion: ranking[side].proposalSetVersion, baseRankings: ranking[side].saved,
    rankings: [{ id: 'A_CSE01', rank: 1 }, { id: 'A_CSE02', rank: 3 }, { id: 'A_CSE03', rank: 2 }, { id: 'B_CSE01', rank: 1 }],
    justifications: [{ id: 'A_CSE03', justification: '=moved up for coverage' }] });
  await both(t, 'saveRankings', change, LDC);
  await both(t, 'saveRankings', change, LDC);
  const latest = await both(t, 'getRankingData', undefined, LDC);
  await both(t, 'saveRankJustification', side => ({ proposalId: 'A_CSE02', justification: 'Strong team', version: latest[side].version }), LDC);
  await both(t, 'autoRankProposals', undefined, LDC);
  // Sharing with the domain, then revoking; only the author can share.
  await both(t, 'saveReviewSharing', { shared: true, proposals: [{ id: 'A_CSE01', version: '', expectedShared: false }] }, LDC);
  await both(t, 'saveReviewSharing', { shared: true, proposals: [{ id: 'A_CSE01', version: '', expectedShared: false }] }, OTHER);
  await both(t, 'getReview', 'A_CSE01', OTHER);
  const owned = await both(t, 'getInitialData', undefined, LDC);
  const version = (side, id, key) => owned[side].domain.reviewed.find(r => r.id === id)[key];
  await both(t, 'saveReviewSharing', side => ({ shared: false, proposals: [{ id: 'A_CSE01', version: version(side, 'A_CSE01', 'sharingVersion'), expectedShared: true }] }), LDC);
  await both(t, 'getReview', 'A_CSE01', OTHER);
  // Selections: choose with remarks, then clear; others cannot.
  await both(t, 'saveProposalSelections', { selections: [{ id: 'A_CSE01', selected: 'Yes', expectedSelected: '-', version: '', remarks: '+ ready', expectedRemarks: '' },
    { id: 'B_CSE01', selected: 'On Hold', expectedSelected: '-', version: '' }] }, LDC);
  await both(t, 'saveProposalSelections', { selections: [{ id: 'A_CSE02', selected: 'Yes', expectedSelected: '-', version: '' }] }, ADMIN);
  const chosen = await both(t, 'getInitialData', undefined, LDC);
  const selection = side => chosen[side].personal.reviewed.find(r => r.id === 'A_CSE01').selectionVersion;
  await both(t, 'saveProposalSelections', side => ({ selections: [{ id: 'A_CSE01', selected: '-', expectedSelected: 'Yes', version: selection(side), remarks: '', expectedRemarks: '+ ready' }] }), LDC);

  // The tables hold what the sheet held, in database form.
  const rows = async sql => (await t.db.query(sql)).rows;
  assert.deepEqual(await rows(`select u.email, d.author_role, d.status, d.handed_off_from is not null as handed_off, d.review_id is not null as closed_by_review
      from review.drafts d join core.users u on u.user_id = d.author_user_id order by d.created_at`), [
    { email: 'assistant@example.com', author_role: 'assistant_reviewer', status: 'submitted_to_ldc', handed_off: false, closed_by_review: false },
    { email: 'ldc@example.com', author_role: 'ldc', status: 'submitted', handed_off: true, closed_by_review: true },
    { email: 'ldc@example.com', author_role: 'ldc', status: 'submitted', handed_off: false, closed_by_review: true }]);
  assert.deepEqual(await rows(`select r.proposal_id, k.rank, k.order_mode, k.justification from review.reviews r
      left join review.rankings k on k.review_id = r.review_id where r.reviewer_user_id = (select user_id from core.users where email = 'ldc@example.com') order by 1`), [
    // The last automatic ranking put them back in score order.
    { proposal_id: 'A_CSE01', rank: 2, order_mode: 'manual', justification: '' },
    { proposal_id: 'A_CSE02', rank: 1, order_mode: 'manual', justification: 'Strong team' },
    { proposal_id: 'A_CSE03', rank: 3, order_mode: 'manual', justification: '=moved up for coverage' },
    { proposal_id: 'B_CSE01', rank: 1, order_mode: 'manual', justification: '' }]);
  assert.deepEqual(await rows(`select revoked_at is not null as revoked from review.review_shares`), [{ revoked: true }]);
  assert.deepEqual(await rows(`select proposal_id, decision, remarks from review.selections order by 1`), [
    { proposal_id: 'A_CSE01', decision: null, remarks: '' }, { proposal_id: 'B_CSE01', decision: 'on_hold', remarks: '' }]);
  assert.equal((await rows(`select comments from review.reviews where proposal_id = 'A_CSE01'`))[0].comments, '-starts like a formula');

  // The database recorded who made each change.
  const actors = (await t.db.query(`select count(*)::int as n from audit.audit_log where actor_user_id is not null`)).rows[0].n;
  assert.ok(actors > 0);
});

test('a save that breaks a database rule saves nothing and says so', async () => {
  const t = await twins();
  // Forbid the final review insert at the database: the whole save must roll back.
  await t.db.exec(`create function review.refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
    create trigger refuse before insert on review.review_ratings for each row execute function review.refuse();`);
  await assert.rejects(t.databasePortal.execute('submitReview', ['cookie', { proposalId: 'A_CSE02', draftVersion: '', ...ratings }], { ...LDC, expiresAt: Date.now() + 3600000 }),
    error => error.status === 503 && /Could not save/.test(error.message));
  assert.equal((await t.db.query('select count(*)::int as n from review.reviews')).rows[0].n, 0);
});
