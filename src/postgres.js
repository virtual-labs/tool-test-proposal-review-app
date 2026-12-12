// Reads the portal's data from PostgreSQL and hands it to domain.js in the same shape the
// Google Sheet has, so every screen and every business rule in domain.js works unchanged.
// When domain.js saves, the rows it changed in that copy are written back to the tables
// in the same transaction, under the database's access rules.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { SheetSnapshot } from './sheets.js';

export const ROLE_CODES = Object.freeze({ Admin: 'admin', PIC: 'pic', LDC: 'ldc', 'Assistant Reviewer': 'assistant_reviewer' });
const ROLE_LABELS = Object.fromEntries(Object.entries(ROLE_CODES).map(([label, code]) => [code, label]));
// Every role a request can act in, Proposal Review's and the other modules'.
export const ACTING_ROLE_CODES = Object.freeze({ ...ROLE_CODES, 'Lab Developer': 'lab_developer', 'Lab Reviewer': 'lab_reviewer' });
const DRAFT_LABELS = { draft: 'Draft', assistant_draft: 'Assistant Draft', submitted_to_ldc: 'Submitted to LDC', submitted: 'Submitted', closed: 'Closed' };
const DECISION_LABELS = { selected: 'Yes', on_hold: 'On Hold', not_selected: 'No' };
const ORDER_LABELS = { manual: 'Manual', auto: 'Auto' };

// Column layouts of the live workbook, in sheet order.
const RATING_HEADERS = ['Clarity of the Proposal (1–6)', 'Academic Relevance (1–6)', 'Pedagogical Value (1–6)', 'Quality of the Proposed Lab (1–6)',
  'Experiment Design (1–6)', 'Job Relevance (1–6)', 'Student Experience (1–6)', 'Overall Rating (1–6)'];
export const TAB_HEADERS = Object.freeze({
  Users: ['Sl. No.', 'Name', 'Email', 'Institute Name', 'Domain', 'Status', 'Role', 'Secondary Role'],
  Proposals: ['Set', 'Proposal ID', 'Domain', 'Lab/Proposal Name', 'Institute Name', 'No. of Experiments', 'Proposal Link', 'Existing Lab Link 1',
    'Existing Lab Link 2', 'Assigned LDC', 'Second LDC Reviewer', 'Status', 'Reviewer', 'Reviewer Email', 'Review Date', 'Assistant Reviewer'],
  'Completed Reviews': ['Review ID', 'Proposal ID', 'Proposal Name', 'Institute Name', 'Domain', 'Reviewer', 'Reviewer Email', 'LDC',
    'Submission Date/Time', 'Role', ...RATING_HEADERS, 'Reviewer Comments / Suggestions', 'Form Version', 'Rating Maximum', 'Rank',
    'Rank Updated At', 'Rank Justification', 'Rank Order Mode', 'Shared With Domain', 'Shared Domain', 'Shared By', 'Sharing Revision',
    'Selected', 'Selection Revision', 'Remarks'],
  'Draft Reviews': ['Draft ID', 'Proposal ID', 'Reviewer Email', 'Answers JSON', 'Updated At', 'Revision', 'Status', 'Review ID',
    'Institute Name', 'Proposal Name', 'Domain', 'Role']
});

// Users with no domain (Admin, PIC) show "Not Applicable", as the sheet did.
// domain.js writes times as ISO text and reads both ISO text and dates, so ISO text is used throughout.
const time = value => value ? new Date(value).toISOString() : '';
const blank = value => value ?? '';

const QUERIES = {
  Users: {
    sql: `select u.full_name, u.email, i.code as institute, d.name as domain, u.status,
                 (select ur.role_code from core.user_roles ur
                   where ur.user_id = u.user_id and ur.revoked_at is null and ur.is_primary limit 1) as primary_role,
                 (select ur.role_code from core.user_roles ur
                   where ur.user_id = u.user_id and ur.revoked_at is null and not ur.is_primary
                     and ur.role_code in ('admin', 'pic', 'ldc', 'assistant_reviewer')
                     and (ur.module_code is null or ur.module_code = 'review')
                   order by ur.granted_at, ur.user_role_id limit 1) as secondary_role
            from core.users u
            left join core.institutes i on i.institute_id = u.institute_id
            left join core.domains d on d.domain_id = u.domain_id
           order by u.list_order`,
    row: (r, n) => [n, r.full_name, r.email, blank(r.institute), r.domain ?? 'Not Applicable', r.status === 'active' ? 'Active' : 'Inactive',
      ROLE_LABELS[r.primary_role] || '', ROLE_LABELS[r.secondary_role] || '']
  },
  Proposals: {
    sql: `select p.proposal_id, p.set_code, d.name as domain, p.lab_name, i.code as institute, p.declared_experiment_count,
                 p.proposal_link, p.existing_lab_link_1, p.existing_lab_link_2,
                 ldc.full_name as assigned_ldc, second.full_name as second_ldc, assistant.full_name as assistant,
                 r.review_id, reviewer.full_name as reviewer, reviewer.email as reviewer_email, r.submitted_at
            from core.proposals p
            join core.domains d on d.domain_id = p.domain_id
            join core.institutes i on i.institute_id = p.institute_id
            left join review.assignments a1 on a1.proposal_id = p.proposal_id and a1.assignment_role = 'ldc'
            left join core.users ldc on ldc.user_id = a1.user_id
            left join review.assignments a2 on a2.proposal_id = p.proposal_id and a2.assignment_role = 'second_ldc'
            left join core.users second on second.user_id = a2.user_id
            left join review.assignments a3 on a3.proposal_id = p.proposal_id and a3.assignment_role = 'assistant'
            left join core.users assistant on assistant.user_id = a3.user_id
            left join review.reviews r on r.proposal_id = p.proposal_id
            left join core.users reviewer on reviewer.user_id = r.reviewer_user_id
           order by p.list_order`,
    row: r => [`Set ${r.set_code}`, r.proposal_id, r.domain, r.lab_name, r.institute, blank(r.declared_experiment_count),
      blank(r.proposal_link), blank(r.existing_lab_link_1), blank(r.existing_lab_link_2), blank(r.assigned_ldc), blank(r.second_ldc),
      r.review_id ? 'Reviewed' : '', blank(r.reviewer), blank(r.reviewer_email), time(r.submitted_at), blank(r.assistant)]
  },
  'Completed Reviews': {
    sql: `select r.review_id, r.proposal_id, p.lab_name, i.code as institute, d.name as domain,
                 reviewer.full_name as reviewer, reviewer.email as reviewer_email, ldc.full_name as ldc,
                 r.submitted_at, r.reviewer_role, r.comments, r.form_version, r.rating_max,
                 (select jsonb_object_agg(c.label || ' (1–6)', rr.score)
                    from review.review_ratings rr join review.review_criteria c on c.criterion_code = rr.criterion_code
                   where rr.review_id = r.review_id) as ratings,
                 k.rank, k.ranked_at, k.justification, k.order_mode,
                 sh.review_id is not null as share_recorded, sh.revoked_at is null as shared,
                 sd.name as shared_domain, sharer.email as shared_by, sh.revision as sharing_revision,
                 s.decision, s.revision as selection_revision, s.remarks
            from review.reviews r
            join core.proposals p on p.proposal_id = r.proposal_id
            join core.domains d on d.domain_id = p.domain_id
            join core.institutes i on i.institute_id = p.institute_id
            join core.users reviewer on reviewer.user_id = r.reviewer_user_id
            left join review.assignments a on a.proposal_id = r.proposal_id and a.assignment_role = 'ldc'
            left join core.users ldc on ldc.user_id = a.user_id
            left join review.rankings k on k.review_id = r.review_id
            left join review.review_shares sh on sh.review_id = r.review_id
            left join core.domains sd on sd.domain_id = sh.shared_domain_id
            left join core.users sharer on sharer.user_id = sh.shared_by
            left join review.selections s on s.proposal_id = r.proposal_id
           order by r.list_order`,
    row: r => [r.review_id, r.proposal_id, r.lab_name, r.institute, r.domain, r.reviewer, r.reviewer_email, blank(r.ldc),
      time(r.submitted_at), ROLE_LABELS[r.reviewer_role] || '', ...RATING_HEADERS.map(h => blank(r.ratings?.[h])), r.comments,
      r.form_version, r.rating_max, blank(r.rank), time(r.ranked_at), blank(r.justification), ORDER_LABELS[r.order_mode] || '',
      r.share_recorded ? (r.shared ? 'Yes' : 'No') : '', r.share_recorded ? String(r.shared_domain).toLowerCase() : '', blank(r.shared_by),
      blank(r.sharing_revision), DECISION_LABELS[r.decision] || '', blank(r.selection_revision), blank(r.remarks)]
  },
  'Draft Reviews': {
    sql: `select dr.draft_id, dr.proposal_id, author.email, dr.answers, dr.updated_at, dr.revision, dr.status, dr.review_id,
                 i.code as institute, p.lab_name, d.name as domain, dr.author_role
            from review.drafts dr
            join core.users author on author.user_id = dr.author_user_id
            join core.proposals p on p.proposal_id = dr.proposal_id
            join core.domains d on d.domain_id = p.domain_id
            join core.institutes i on i.institute_id = p.institute_id
           order by dr.created_at, dr.draft_id`,
    row: r => [r.draft_id, r.proposal_id, r.email, JSON.stringify(r.answers), time(r.updated_at), r.revision, DRAFT_LABELS[r.status],
      blank(r.review_id), r.institute, r.lab_name, r.domain, ROLE_LABELS[r.author_role] || '']
  }
};

function cell(value) {
  if (typeof value === 'number') return { effectiveValue: { numberValue: value } };
  if (typeof value === 'boolean') return { effectiveValue: { boolValue: value } };
  return { effectiveValue: { stringValue: String(value ?? '') } };
}

async function buildSnapshot(client, names) {
  const tables = {};
  for (const name of names) {
    const query = QUERIES[name];
    if (!query) throw new Error(`Missing requested sheet: ${name}`);
    const { rows } = await client.query(query.sql);
    tables[name] = [TAB_HEADERS[name], ...rows.map((row, index) => query.row(row, index + 1))];
  }
  return new SheetSnapshot(sheetPayload(tables));
}

// ---- Writing back what domain.js changed -------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT_CODES = Object.fromEntries(Object.entries(DRAFT_LABELS).map(([code, label]) => [label, code]));
const DECISION_CODES = { Yes: 'selected', 'On Hold': 'on_hold', No: 'not_selected', '-': null, '': null };
const ORDER_CODES = { Manual: 'manual', Auto: 'auto', '': null };
// Columns the sheet kept by hand but the database works out from the reviews.
const DERIVED_PROPOSAL_COLUMNS = new Set(['Status', 'Reviewer', 'Reviewer Email', 'Review Date']);
const RANK_COLUMNS = ['Rank', 'Rank Updated At', 'Rank Justification', 'Rank Order Mode'];
const SHARE_COLUMNS = ['Shared With Domain', 'Shared Domain', 'Shared By', 'Sharing Revision'];
const SELECTION_COLUMNS = ['Selected', 'Selection Revision', 'Remarks'];

// domain.js adds a leading apostrophe to text that a spreadsheet would run as a formula.
const plain = value => value instanceof Date ? value.toISOString()
  : typeof value === 'string' ? value.replace(/^'(?=\s*[=+@-])/, '') : value ?? '';
const textOf = value => String(plain(value)).trim();
const uuidOr = value => UUID.test(textOf(value)) ? textOf(value).toLowerCase() : randomUUID();
const timeOf = value => {
  const raw = plain(value);
  if (raw === '') return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new Error(`Unreadable time "${raw}"`);
  return date.toISOString();
};
const rankOf = value => {
  const raw = textOf(value);
  if (raw === '') return null;
  if (!/^[1-9]\d*$/.test(raw)) throw new Error(`Unreadable rank "${raw}"`);
  return Number(raw);
};
const codeOf = (codes, value, what) => {
  const key = textOf(value);
  if (!(key in codes)) throw new Error(`Unknown ${what} "${key}"`);
  return codes[key];
};

// Lists the rows of one tab that domain.js added or changed, as header-keyed records.
export function changedRows(snapshot, original, name) {
  const sheet = snapshot.getSheetByName(name), before = original.get(name);
  if (!sheet || !before) return [];
  const headers = before[0];
  const now = sheet.values[0] || [];
  if (now.length !== headers.length || now.some((header, i) => header !== headers[i])) throw new Error(`Unexpected column change in ${name}`);
  const changes = [];
  for (let r = 1; r < sheet.values.length; r++) {
    const current = sheet.values[r] || [], old = before[r];
    const record = Object.fromEntries(headers.map((header, i) => [header, plain(current[i])]));
    if (!old) {
      if (headers.some(header => textOf(record[header]) !== '')) changes.push({ record, isNew: true, changed: new Set(headers) });
      continue;
    }
    const changed = new Set(headers.filter((header, i) => String(plain(current[i])) !== String(plain(old[i]))));
    if (changed.size) changes.push({ record, isNew: false, changed, previous: Object.fromEntries(headers.map((header, i) => [header, plain(old[i])])) });
  }
  return changes;
}

function only(change, allowed, where) {
  const unexpected = [...change.changed].filter(header => !allowed.has(header));
  if (unexpected.length) throw new Error(`Unexpected change to ${unexpected.join(', ')} in ${where}`);
}

async function exactlyOne(client, sql, params, what) {
  const { rowCount } = await client.query(sql, params);
  if (rowCount !== 1) throw new Error(`Could not save ${what}`);
}

async function writeReview(client, change, user) {
  const r = change.record;
  const id = textOf(r['Review ID']).toLowerCase();
  if (!change.isNew) {
    only(change, new Set([...RANK_COLUMNS, ...SHARE_COLUMNS, ...SELECTION_COLUMNS]), `review ${id}`);
  } else {
    if (!UUID.test(id)) throw new Error('A new review needs a Review ID');
    if (textOf(r['Reviewer Email']).toLowerCase() !== user.email) throw new Error('A review can only be saved by its reviewer');
    await exactlyOne(client, `insert into review.reviews (review_id, proposal_id, reviewer_user_id, reviewer_role, submitted_at, comments)
      values ($1, $2, $3, $4, $5, $6)`, [id, textOf(r['Proposal ID']), user.user_id, codeOf(ROLE_CODES, r.Role, 'review role'),
      timeOf(r['Submission Date/Time']), textOf(r['Reviewer Comments / Suggestions'])], 'the review');
    const ratings = Object.fromEntries(RATING_HEADERS.map(header => [header, Number(textOf(r[header]))]));
    const { rowCount } = await client.query(`insert into review.review_ratings (review_id, criterion_code, score)
      select $1, c.criterion_code, (x.value)::smallint from jsonb_each_text($2::jsonb) x
        join review.review_criteria c on c.label || ' (1–6)' = x.key`, [id, JSON.stringify(ratings)]);
    if (rowCount !== RATING_HEADERS.length) throw new Error('Could not save every rating');
  }
  const touched = columns => columns.some(header => change.changed.has(header) && !(change.isNew && textOf(r[header]) === ''));
  if (touched(RANK_COLUMNS)) {
    await exactlyOne(client, `insert into review.rankings (review_id, reviewer_user_id, domain_id, set_code, rank, justification, order_mode, ranked_at)
      select r.review_id, r.reviewer_user_id, p.domain_id, p.set_code, $2, $3, $4, $5
        from review.reviews r join core.proposals p on p.proposal_id = r.proposal_id where r.review_id = $1
      on conflict (review_id) do update set rank = excluded.rank, justification = excluded.justification,
        order_mode = excluded.order_mode, ranked_at = excluded.ranked_at`,
    [id, rankOf(r.Rank), textOf(r['Rank Justification']), codeOf(ORDER_CODES, r['Rank Order Mode'], 'rank order mode'), timeOf(r['Rank Updated At'])], 'the ranking');
  }
  if (touched(SHARE_COLUMNS)) {
    const shared = textOf(r['Shared With Domain']).toLowerCase() === 'yes';
    await exactlyOne(client, `insert into review.review_shares (review_id, shared_domain_id, shared_by, revoked_at, revision)
      select $1, d.domain_id, $3, case when $4 then null else now() end, $5 from core.domains d where lower(d.name) = lower($2)
      on conflict (review_id) do update set shared_domain_id = excluded.shared_domain_id, shared_by = excluded.shared_by,
        shared_at = case when $4 then now() else review.review_shares.shared_at end, revoked_at = excluded.revoked_at, revision = excluded.revision`,
    [id, textOf(r['Shared Domain']), user.user_id, shared, uuidOr(r['Sharing Revision'])], 'the sharing');
  }
  if (touched(SELECTION_COLUMNS)) {
    const decision = codeOf(DECISION_CODES, r.Selected, 'selection');
    await exactlyOne(client, `insert into review.selections (proposal_id, decision, remarks, decided_by, decided_at, revision)
      values ($1, $2, $3, $4, now(), $5)
      on conflict (proposal_id) do update set decision = excluded.decision, remarks = excluded.remarks,
        decided_by = excluded.decided_by, decided_at = excluded.decided_at, revision = excluded.revision`,
    [textOf(r['Proposal ID']), decision, textOf(r.Remarks), decision ? user.user_id : null, uuidOr(r['Selection Revision'])], 'the selection');
  }
}

async function writeDraft(client, change, user) {
  const r = change.record, id = textOf(r['Draft ID']).toLowerCase();
  if (!UUID.test(id)) throw new Error('A draft needs a Draft ID');
  let answers;
  try { answers = JSON.parse(textOf(r['Answers JSON']) || '{}'); } catch { throw new Error('Draft answers are not valid JSON'); }
  const status = codeOf(DRAFT_CODES, r.Status, 'draft status');
  const reviewId = textOf(r['Review ID']) ? textOf(r['Review ID']).toLowerCase() : null;
  if (change.isNew) {
    const author = textOf(r['Reviewer Email']).toLowerCase();
    // A new draft for someone else is an assistant's hand-off to the LDC, made from the assistant's own draft.
    const handedOffFrom = author === user.email ? null : textOf(answers.assistantOrigin?.draftId).toLowerCase() || null;
    await exactlyOne(client, `insert into review.drafts (draft_id, proposal_id, author_user_id, author_role, answers, status, review_id, handed_off_from, revision, updated_at)
      select $1, $2, u.user_id, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()) from core.users u where u.email = $3`,
    [id, textOf(r['Proposal ID']), author, codeOf(ROLE_CODES, r.Role, 'draft role'), JSON.stringify(answers), status, reviewId, handedOffFrom,
      uuidOr(r.Revision), timeOf(r['Updated At'])], 'the draft');
    return;
  }
  only(change, new Set(['Answers JSON', 'Updated At', 'Revision', 'Status', 'Review ID', 'Institute Name', 'Proposal Name', 'Domain', 'Role']), `draft ${id}`);
  await exactlyOne(client, `update review.drafts set answers = $2, status = $3, review_id = $4, revision = $5 where draft_id = $1`,
    [id, JSON.stringify(answers), status, reviewId, uuidOr(r.Revision)], 'the draft');
}

// Writes the changes in an order the access rules accept: a final review exists before the
// drafts it closes, and an assistant's draft exists before the LDC draft handed off from it.
export async function writeChanges(client, snapshot, original, user) {
  if (!user) throw new Error('Saving needs a signed-in user');
  if (changedRows(snapshot, original, 'Users').length) throw new Error('Unexpected change to Users');
  for (const change of changedRows(snapshot, original, 'Proposals')) {
    if (change.isNew) throw new Error('Unexpected new proposal');
    only(change, DERIVED_PROPOSAL_COLUMNS, `proposal ${change.record['Proposal ID']}`);
  }
  for (const change of changedRows(snapshot, original, 'Completed Reviews')) await writeReview(client, change, user);
  for (const change of changedRows(snapshot, original, 'Draft Reviews')) await writeDraft(client, change, user);
}

// Builds the Sheets API payload that SheetSnapshot reads.
export function sheetPayload(tables) {
  return { properties: { timeZone: 'Asia/Kolkata' }, sheets: Object.entries(tables).map(([title, rows], sheetId) => ({
    properties: { title, sheetId, gridProperties: { rowCount: rows.length, columnCount: rows[0].length } },
    data: [{ rowData: rows.map(row => ({ values: row.map(cell) })) }]
  })) };
}

// The SSL certificate can be given as a file path (local) or as the certificate text (Vercel).
export function poolConfig(settings) {
  if (!settings.databaseUrl) throw new Error('DATABASE_URL is not set.');
  if (!settings.databaseCa) throw new Error('DATABASE_CA_CERT is not set.');
  const ca = settings.databaseCa.includes('-----BEGIN') ? settings.databaseCa.replaceAll('\\n', '\n') : readFileSync(settings.databaseCa, 'utf8');
  const url = new URL(settings.databaseUrl);
  for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) url.searchParams.delete(key);
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true }, application_name: 'vlabs-portal',
    max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, statement_timeout: 15000 };
}

export class PostgresData {
  constructor(settings, pool) {
    this.settings = settings;
    this.pool = pool || new pg.Pool(poolConfig(settings));
    }

  // Runs callback inside one transaction that carries the request's identity, so the
  // database's access rules see who is asking. Anything thrown rolls the transaction back.
  async transaction(principal, callback, { write = false } = {}) {
    const client = await this.pool.connect();
    let broken;
    try {
      await client.query(write ? 'begin' : 'begin read only');
      let user = null;
      if (principal?.email) user = (await client.query('select user_id, email, roles from app.login_user($1)', [principal.email])).rows[0] || null;
      const role = ACTING_ROLE_CODES[principal?.activeRole] || '';
      await client.query(`select set_config('app.user_id', $1, true), set_config('app.active_role', $2, true),
        set_config('app.request_id', $3, true)`, [user?.user_id || '', user?.roles.includes(role) ? role : '', randomUUID()]);
      const result = await callback(client, user);
      await client.query('commit');
      return result;
    } catch (error) {
      try { await client.query('rollback'); } catch (rollbackError) { broken = rollbackError; }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  // Sign-in check, before any identity exists: an active user with a usable primary role.
  async registeredUser(email) {
    const { rows } = await this.pool.query(`select full_name, primary_role,
      development.is_open_to(user_id) as development
      from app.login_user($1)`, [email]);
    const row = rows[0];
    // Someone who only develops labs signs in as Lab Developer once Development Tracking is released to their institute.
    const primaryRole = ROLE_LABELS[row?.primary_role] || (row?.primary_role === 'lab_developer' && row.development ? 'Lab Developer' : '');
    return row && String(row.full_name || '').trim() && primaryRole ? { primaryRole } : null;
  }

  // Every role the person can act in now, as the role picker names them.
  async actingRoles(email) {
    const { rows } = await this.pool.query(`select roles, primary_role,
      development.is_open_to(user_id) as development
      from app.login_user($1)`, [email]);
    if (!rows[0]) return [];
    const labels = Object.fromEntries(Object.entries(ACTING_ROLE_CODES).map(([label, code]) => [code, label]));
    const order = Object.keys(ACTING_ROLE_CODES);
    return [...new Set(rows[0].roles.map(code => labels[code]).filter(label => label && label !== 'Lab Reviewer'
      && (label !== 'Lab Developer' || rows[0].development)))]
      .sort((a, b) => (a === labels[rows[0].primary_role] ? -1 : b === labels[rows[0].primary_role] ? 1 : order.indexOf(a) - order.indexOf(b)));
  }

  // Builds the sheet-shaped copy inside one transaction, runs fn on it, and for a save writes
  // back what fn changed before committing. Saves wait for each other, as the sheet lock did.
  async withSnapshot(principal, names, write, fn) {
    return this.transaction(principal, async (client, user) => {
      if (write) await client.query("select pg_advisory_xact_lock(hashtext('vlabs:proposal-review'))");
      const snapshot = await buildSnapshot(client, names);
      const original = new Map(names.map(name => [name, structuredClone(snapshot.getSheetByName(name).values)]));
      const result = await fn(snapshot);
      if (write) await writeChanges(client, snapshot, original, user);
      return result;
    }, { write });
  }

  async snapshot(names, principal) {
    return this.withSnapshot(principal, names, false, snapshot => snapshot);
  }

  async end() { await this.pool.end(); }
}
