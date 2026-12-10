// Shared test data for the database tests: a small workbook and an in-memory PostgreSQL.
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations } from '../scripts/db-migrate.js';

export const RATING_HEADERS = ['Clarity of the Proposal (1–6)', 'Academic Relevance (1–6)', 'Pedagogical Value (1–6)', 'Quality of the Proposed Lab (1–6)',
  'Experiment Design (1–6)', 'Job Relevance (1–6)', 'Student Experience (1–6)', 'Overall Rating (1–6)'];
export const REVIEW_HEADERS = ['Review ID', 'Proposal ID', 'Reviewer Email', 'Submission Date/Time', 'Role', ...RATING_HEADERS,
  'Reviewer Comments / Suggestions', 'Form Version', 'Rating Maximum', 'Rank', 'Rank Updated At', 'Rank Justification', 'Rank Order Mode',
  'Shared With Domain', 'Shared Domain', 'Shared By', 'Sharing Revision', 'Selected', 'Selection Revision', 'Remarks'];
export const ID1 = '11111111-1111-4111-8111-111111111111', ID2 = '22222222-2222-4222-8222-222222222222';

export function review(id, proposal, overrides = {}) {
  const row = { 'Review ID': id, 'Proposal ID': proposal, 'Reviewer Email': 'Ldc@Example.com', 'Submission Date/Time': '13/11/2026 22:38:59', Role: 'LDC 1',
    'Reviewer Comments / Suggestions': 'Good', 'Form Version': 2, 'Rating Maximum': 6, Rank: 1, 'Rank Updated At': '2026-10-14T22:45:27.501Z',
    'Rank Justification': '', 'Rank Order Mode': 'Manual', 'Shared With Domain': '', 'Shared Domain': '', 'Shared By': '', 'Sharing Revision': '',
    Selected: 'Yes', 'Selection Revision': '', Remarks: '' };
  RATING_HEADERS.forEach(header => { row[header] = 5; });
  return Object.assign(row, overrides);
}

export function workbookTabs({ reviews = [review(ID1, 'A_CSE01')] } = {}) {
  return {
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
}

export function workbook(options) {
  const tabs = workbookTabs(options);
  return { getSheetByName: name => tabs[name] ? { values: tabs[name], cells: [] } : null };
}

export async function database() {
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

// A connection pool that acts as the portal_app login, so the access rules apply as in production.
// PGlite has one connection, so requests take turns, as they would queue for a pooled connection.
export function portalPool(db) {
  const query = (sql, params) => params ? db.query(sql, params) : db.query(sql);
  let turn = Promise.resolve();
  const take = () => { let release; const previous = turn; turn = new Promise(resolve => { release = resolve; }); return previous.then(() => release); };
  return {
    async connect() {
      const release = await take();
      return { async query(sql, params) { if (/^begin/.test(sql)) { await db.exec(`${sql}; set local role portal_app`); return { rows: [] }; } return query(sql, params); }, release };
    },
    async query(sql, params) {
      const release = await take();
      try { await db.exec('begin; set local role portal_app'); try { return await query(sql, params); } finally { await db.exec('commit'); } } finally { release(); }
    },
    async end() {}
  };
}
