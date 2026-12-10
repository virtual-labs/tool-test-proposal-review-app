// Reads the portal's data from PostgreSQL and hands it to domain.js in the same
// shape the Google Sheet has, so every read screen works unchanged.
// Saving through PostgreSQL arrives in the next step; until then this source is read-only.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { SheetSnapshot } from './sheets.js';
import { PortalError } from './errors.js';

export const ROLE_CODES = Object.freeze({ Admin: 'admin', PIC: 'pic', LDC: 'ldc', 'Assistant Reviewer': 'assistant_reviewer' });
const ROLE_LABELS = Object.fromEntries(Object.entries(ROLE_CODES).map(([label, code]) => [code, label]));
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
    this.readOnly = true;
  }

  // Runs callback inside one transaction that carries the request's identity, so the
  // database's access rules see who is asking. Anything thrown rolls the transaction back.
  async transaction(principal, callback, { write = false } = {}) {
    const client = await this.pool.connect();
    let broken;
    try {
      await client.query(write ? 'begin' : 'begin read only');
      let user = null;
      if (principal?.email) user = (await client.query('select user_id, roles from app.login_user($1)', [principal.email])).rows[0] || null;
      const role = ROLE_CODES[principal?.activeRole] || '';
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
    const { rows } = await this.pool.query('select full_name, primary_role from app.login_user($1)', [email]);
    const primaryRole = ROLE_LABELS[rows[0]?.primary_role];
    return rows[0] && String(rows[0].full_name || '').trim() && primaryRole ? { primaryRole } : null;
  }

  async snapshot(_id, names, principal) {
    return this.transaction(principal, async client => {
      const tables = {};
      for (const name of names) {
        const query = QUERIES[name];
        if (!query) throw new Error(`Missing requested sheet: ${name}`);
        const { rows } = await client.query(query.sql);
        tables[name] = [TAB_HEADERS[name], ...rows.map((row, index) => query.row(row, index + 1))];
      }
      return new SheetSnapshot(sheetPayload(tables));
    });
  }

  async commit(_id, db) {
    if (db.pending.length) throw new PortalError('Saving is not switched on yet while the portal reads from the database.', 503);
  }

  async end() { await this.pool.end(); }
}
