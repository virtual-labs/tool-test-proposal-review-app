import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations } from '../scripts/db-migrate.js';
import { runImport } from '../scripts/db-import.js';
import { buildImport, pairProposers, contactDirectory, parseTime, experimentTitles, roleCode } from '../src/db/import-workbook.js';

const RATING_HEADERS = ['Clarity of the Proposal (1–6)', 'Academic Relevance (1–6)', 'Pedagogical Value (1–6)', 'Quality of the Proposed Lab (1–6)',
  'Experiment Design (1–6)', 'Job Relevance (1–6)', 'Student Experience (1–6)', 'Overall Rating (1–6)'];
const REVIEW_HEADERS = ['Review ID', 'Proposal ID', 'Reviewer Email', 'Submission Date/Time', 'Role', ...RATING_HEADERS,
  'Reviewer Comments / Suggestions', 'Form Version', 'Rating Maximum', 'Rank', 'Rank Updated At', 'Rank Justification', 'Rank Order Mode',
  'Shared With Domain', 'Shared Domain', 'Shared By', 'Sharing Revision', 'Selected', 'Selection Revision', 'Remarks'];
const ID1 = '11111111-1111-4111-8111-111111111111', ID2 = '22222222-2222-4222-8222-222222222222';

function review(id, proposal, overrides = {}) {
  const row = { 'Review ID': id, 'Proposal ID': proposal, 'Reviewer Email': 'Ldc@Example.com', 'Submission Date/Time': '13/11/2026 22:38:59', Role: 'LDC 1',
    'Reviewer Comments / Suggestions': 'Good', 'Form Version': 2, 'Rating Maximum': 6, Rank: 1, 'Rank Updated At': '2026-10-14T22:45:27.501Z',
    'Rank Justification': '', 'Rank Order Mode': 'Manual', 'Shared With Domain': '', 'Shared Domain': '', 'Shared By': '', 'Sharing Revision': '',
    Selected: 'Yes', 'Selection Revision': '', Remarks: '' };
  RATING_HEADERS.forEach(header => { row[header] = 5; });
  return Object.assign(row, overrides);
}

function workbook({ reviews = [review(ID1, 'A_CSE01')] } = {}) {
  const tabs = {
    'Dropdown-lists': [['Domain', 'Institute', 'Institute Full Name'], ['Computer Science & Engineering', 'IITD', 'IIT Delhi'], ['Not Applicable', 'DEI', 'Dayalbagh Educational Institute']],
    Users: [['Name', 'Email', 'Institute Name', 'Domain', 'Status', 'Role', 'Secondary Role'],
      ['Reviewer One', 'ldc@example.com', 'IITD', 'Computer Science & Engineering', 'Active', 'LDC', 'PIC'],
      ['Admin Person', 'admin@example.com', 'DEI', 'Not Applicable', 'Active', 'Admin', '']],
    Proposals: [['Set', 'Proposal ID', 'Domain', 'Lab/Proposal Name', 'Institute Name', 'No. of Experiments', 'Proposal Link', 'Existing Lab Link 1', 'Existing Lab Link 2', 'Assigned LDC', 'Second LDC Reviewer', 'Assistant Reviewer'],
      ['Set A', 'A_CSE01', 'Computer Science & Engineering', 'Lab One', 'IITD', 2, 'https://example.com/a', '', '', 'Reviewer One', '', ''],
      ['Set A', 'A_CSE02', 'Computer Science & Engineering', 'Lab Two', 'DEI', 1, '', '', '', 'reviewer one', '', '']],
    'Completed Reviews': [REVIEW_HEADERS, ...reviews.map(row => REVIEW_HEADERS.map(header => row[header] ?? ''))],
    'Draft Reviews': [['Draft ID', 'Proposal ID', 'Reviewer Email', 'Answers JSON', 'Updated At', 'Revision', 'Status', 'Review ID', 'Role']],
    'Proposal Experiments': [['Proposal ID', 'Number of experiments', 'List of experiments', 'Proposer Name(s)', 'Proposer Email(s)', 'Proposer Phone(s)'],
      ['A_CSE01', 2, '1. First experiment\n2) Second experiment', 'Dr. Asha Rao\nProf. Vijay Kumar', 'vkumar@iitd.ac.in\nasha.rao@iitd.ac.in', '+91-9000000001'],
      ['A_CSE02', 1, '1. Only experiment', 'Prof. Vijay Kumar', 'vkumar@iitd.ac.in', '+91-9000000001']]
  };
  return { getSheetByName: name => tabs[name] ? { values: tabs[name], cells: [] } : null };
}

async function database() {
  const db = new PGlite();
  const client = {
    async query(sql, params) {
      if (params) return db.query(sql, params);
      return (await db.exec(sql)).at(-1) ?? { rows: [] };
    }
  };
  await applyMigrations(client, () => {});
  return { db, client };
}

test('role labels, experiment lists and day/month/year times are read as the app reads them', () => {
  assert.equal(roleCode('LDC 2'), 'ldc');
  assert.equal(roleCode(' assistant reviewer '), 'assistant_reviewer');
  assert.equal(roleCode('Reviewer'), '');
  assert.deepEqual(experimentTitles('1. One\n\n2) Two\n3 - Three'), ['One', 'Two', 'Three']);
  assert.equal(parseTime('13/11/2026 22:38:59', 'Asia/Kolkata').toISOString(), '2026-11-13T17:08:59.000Z');
  assert.equal(parseTime('2026-10-14T22:45:27.501Z', 'Asia/Kolkata').toISOString(), '2026-10-14T22:45:27.501Z');
  assert.equal(parseTime('soon', 'Asia/Kolkata'), null);
});

test('proposer details are paired only when it is safe', () => {
  const directory = contactDirectory([{ names: 'Prof. Vijay Kumar', emails: 'vkumar@iitd.ac.in', phones: '+91-9000000001' }]);
  const { people, warnings } = pairProposers('A_X1', 'Dr. Asha Rao\nProf. Vijay Kumar', 'vkumar@iitd.ac.in\nasha.rao@iitd.ac.in\nextra@gmail.com', '+91-9000000001\n+91-9000000009', directory);
  // The directory knows Vijay Kumar's number, so the other number is Asha Rao's even though it is listed first.
  assert.deepEqual(people.map(p => [p.full_name, p.email, p.phone]), [['Dr. Asha Rao', 'asha.rao@iitd.ac.in', '+91-9000000009'], ['Prof. Vijay Kumar', 'vkumar@iitd.ac.in', '+91-9000000001']]);
  assert.deepEqual(warnings.map(w => [w.kind, w.items]), [['email not matched to a person (not imported)', ['extra@gmail.com']]]);
  // A_EE10 pattern: two addresses known for one person, one left over for the other.
  const known = contactDirectory([{ names: 'Prof. RS Anand', emails: 'r.anand@ee.iitr.ac.in\nanandfee@gmail.com', phones: '' }]);
  const leftOver = pairProposers('A_X3', 'Prof. RS Anand\nProf. Sharad K. Pradhan', 'r.anand@ee.iitr.ac.in\nanandfee@gmail.com\ndirector@thdcihet.ac.in', '', known);
  assert.deepEqual(leftOver.people.map(p => p.email), ['r.anand@ee.iitr.ac.in', 'director@thdcihet.ac.in']);
  assert.deepEqual(leftOver.warnings, []);
  const unsure = pairProposers('A_X2', 'Dr. Asha Rao\nDr. Ravi Shah\nProf. Vijay Kumar', '', '+91-9000000007', directory);
  assert.deepEqual(unsure.people.map(p => p.phone), [null, null, null]);
  assert.deepEqual(unsure.warnings.map(w => w.items), [['+91-9000000007']]);
});

test('the workbook builds without problems and reports what it changed', () => {
  const built = buildImport(workbook({ reviews: [review(ID1, 'A_CSE01'), review(ID1, 'A_CSE02', { Rank: 2, Selected: '' })] }), { newId: () => ID2 });
  assert.deepEqual(built.problems, []);
  assert.equal(built.data.reviews[1].review_id, ID2);
  assert.match(built.warnings[0].kind, /Review ID used twice/);
  assert.deepEqual(built.data.userRoles.map(r => [r.role_code, r.module_code, r.is_primary]), [['ldc', 'review', true], ['pic', 'review', false], ['admin', null, true]]);
  assert.equal(built.data.users[1].domain_name, null);
  assert.equal(built.data.assignments.length, 2);
});

test('missing ratings, unknown reviewers and wrong counts stop the import', () => {
  const blankRating = review(ID1, 'A_CSE01', { 'Quality of the Proposed Lab (1–6)': '' });
  const unknownReviewer = review(ID2, 'A_CSE02', { 'Reviewer Email': 'nobody@example.com' });
  const { problems } = buildImport(workbook({ reviews: [blankRating, unknownReviewer] }));
  assert.ok(problems.some(p => /Quality of the Proposed Lab .* must be 1–6/.test(p)));
  assert.ok(problems.some(p => /no user with email "nobody@example.com"/.test(p)));
});

test('dry run saves nothing; commit saves and checks; replace is refused after the portal has written', async () => {
  const { db, client } = await database();
  const built = buildImport(workbook());
  const quiet = () => {};
  assert.equal((await runImport(client, built, { log: quiet })).saved, false);
  assert.equal((await db.query('select count(*)::int as n from core.users')).rows[0].n, 0);
  const saved = await runImport(client, built, { commit: true, log: quiet });
  assert.ok(saved.saved && saved.checks.every(check => check.ok));
  assert.deepEqual((await db.query('select experiment_id from core.experiments order by 1')).rows.map(r => r.experiment_id), ['EXP-0001', 'EXP-0002', 'EXP-0003']);
  assert.equal((await db.query("select to_char(submitted_at at time zone 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI:SS') as t from review.reviews")).rows[0].t, '13/11/2026 22:38:59');
  await assert.rejects(runImport(client, built, { commit: true, log: quiet }), /already holds data/);
  assert.ok((await runImport(client, built, { commit: true, replace: true, log: quiet })).saved);
  assert.equal((await db.query('select min(experiment_id) as id from core.experiments')).rows[0].id, 'EXP-0001');
  const ldc = (await db.query("select user_id from core.users where email = 'ldc@example.com'")).rows[0].user_id;
  await db.exec('begin; set local role portal_app;');
  await db.query("select set_config('app.user_id', $1, true), set_config('app.active_role', 'ldc', true)", [ldc]);
  await db.query("insert into review.drafts (proposal_id, author_user_id, author_role, status) values ('A_CSE02', $1, 'ldc', 'draft')", [ldc]);
  await db.exec('commit');
  await assert.rejects(runImport(client, built, { commit: true, replace: true, log: quiet }), /refused so live data is not lost/);
});
