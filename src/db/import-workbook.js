// Converts the Google Sheets workbook into rows for the PostgreSQL tables, loads them,
// and checks the result against the workbook. Used by scripts/db-import.js.
import { randomUUID } from 'node:crypto';

export const SOURCE_TABS = ['Users', 'Proposals', 'Completed Reviews', 'Draft Reviews', 'Dropdown-lists', 'Proposal Experiments'];

const RATINGS = [
  ['clarity', 'Clarity of the Proposal (1–6)'],
  ['academic_relevance', 'Academic Relevance (1–6)'],
  ['pedagogical_need', 'Pedagogical Value (1–6)'],
  ['quality', 'Quality of the Proposed Lab (1–6)'],
  ['experiment_design', 'Experiment Design (1–6)'],
  ['job_relevance', 'Job Relevance (1–6)'],
  ['user_experience', 'Student Experience (1–6)'],
  ['overall_rating', 'Overall Rating (1–6)']
];
const ROLES = { 'admin': 'admin', 'pic': 'pic', 'assistant reviewer': 'assistant_reviewer' };
// "-" is what the portal saves when an LDC clears a selection; it means no decision.
const SELECTIONS = { 'yes': 'selected', 'on hold': 'on_hold', 'no': 'not_selected', '-': null };
const DRAFT_STATUSES = { 'draft': 'draft', 'assistant draft': 'assistant_draft', 'submitted to ldc': 'submitted_to_ldc', 'submitted': 'submitted', 'closed': 'closed' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TITLE_WORDS = new Set(['dr', 'prof', 'professor', 'mr', 'mrs', 'ms', 'shri', 'smt', 'sh']);

const text = value => value == null ? '' : value instanceof Date ? value.toISOString() : String(value).trim();
const key = value => text(value).toLowerCase().replace(/\s+/g, ' ');

// Role labels as the current app reads them: LDC, LDC 1, LDC 2 ... all mean LDC.
export function roleCode(value) {
  const label = key(value);
  if (ROLES[label]) return ROLES[label];
  return /^ldc(?:\s*[1-9]\d*)?$/.test(label) ? 'ldc' : '';
}

// Reads one tab of a SheetSnapshot into header-keyed records that keep their cells.
export function tabRecords(snapshot, name) {
  const sheet = snapshot.getSheetByName(name);
  if (!sheet) throw new Error(`Missing tab: ${name}`);
  const values = sheet.values;
  const headers = (values[0] || []).map(text);
  const records = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] || [];
    if (!row.some(value => text(value) !== '')) continue;
    const record = { _row: r + 1, _cells: {} };
    headers.forEach((header, c) => {
      if (!header) return;
      record[header] = row[c] ?? '';
      record._cells[header] = sheet.cells[r]?.[c];
    });
    records.push(record);
  }
  return { headers, records };
}

// A URL typed in the cell, or the single link behind its text, or a HYPERLINK formula.
export function cellLink(record, heading) {
  const valid = value => /^https?:\/\/\S+$/i.test(text(value)) ? text(value) : '';
  const direct = valid(record[heading]);
  if (direct) return direct;
  const cell = record._cells?.[heading];
  if (!cell) return '';
  const whole = valid(cell.hyperlink || cell.textFormat?.link?.uri);
  if (whole) return whole;
  const runs = [...new Set((cell.textFormatRuns || []).map(run => valid(run.format?.link?.uri)).filter(Boolean))];
  if (runs.length === 1) return runs[0];
  const match = /^=\s*HYPERLINK\s*\(\s*"((?:[^"]|"")*)"\s*[,;]/i.exec(cell.userEnteredValue?.formulaValue || '');
  return match ? valid(match[1].replace(/""/g, '"')) : '';
}

// Wall-clock time in the spreadsheet's time zone to an exact instant.
export function zonedTime(year, month, day, hour, minute, second, zone) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  let utc = wall;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(utc)).map(part => [part.type, part.value]));
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    utc = wall - (shown - utc);
  }
  return new Date(utc);
}

// Dates arrive as Date objects, ISO text, or day/month/year text typed in the sheet.
export function parseTime(value, zone) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = text(value);
  if (!raw) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (dmy) return zonedTime(+dmy[3], +dmy[2], +dmy[1], +(dmy[4] || 0), +(dmy[5] || 0), +(dmy[6] || 0), zone);
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function wholeNumber(value) {
  const raw = text(value);
  if (raw === '') return null;
  const number = Number(raw);
  return Number.isInteger(number) ? number : NaN;
}

function lines(value) {
  return text(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

// Splits "1. Title" lines; the order of the lines is the experiment order.
export function experimentTitles(value) {
  return lines(value).map(line => line.replace(/^\(?\d+\s*[.)\-:]\s*/, '').trim()).filter(Boolean);
}

function nameTokens(name) {
  return key(name).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(token => token.length >= 2 && !TITLE_WORDS.has(token));
}

function emailScore(name, email) {
  const local = email.split('@')[0].replace(/[^a-z]/g, '');
  const tokens = nameTokens(name);
  let score = tokens.filter(token => token.length >= 3 && local.includes(token)).length * 2;
  const initials = tokens.map(token => token[0]).join('');
  if (initials.length >= 2 && local.startsWith(initials)) score += 1;
  return score;
}

const personKey = name => nameTokens(name).join(' ');

// Learns whose email and phone is whose from rows that leave no doubt: a single
// proposer, or as many emails (or phones) as people. Used to place details in rows
// that list more people than contact details.
export function contactDirectory(rows) {
  const emails = new Map(), phones = new Map();
  const remember = (map, person, value) => {
    if (!map.has(value)) map.set(value, new Set());
    map.get(value).add(personKey(person));
  };
  for (const row of rows) {
    const names = lines(row.names), rowEmails = lines(row.emails).map(email => email.toLowerCase()), rowPhones = lines(row.phones);
    if (names.length === 1) {
      rowEmails.forEach(email => remember(emails, names[0], email));
      rowPhones.forEach(phone => remember(phones, names[0], phone));
    } else if (names.length > 1) {
      if (rowEmails.length === names.length && names.every((name, i) => emailScore(name, rowEmails[i]) > 0)) names.forEach((name, i) => remember(emails, name, rowEmails[i]));
      if (rowPhones.length === names.length) names.forEach((name, i) => remember(phones, name, rowPhones[i]));
    }
  }
  // A detail seen with two different people is not trusted.
  const owner = map => new Map([...map].filter(([, people]) => people.size === 1).map(([value, people]) => [value, [...people][0]]));
  return { emails: owner(emails), phones: owner(phones) };
}

// Pairs proposer names with emails and phones: by the name in the email address, by
// the directory, by an equal count, by the one person and one email left over, or for
// a single proposer. Anything still in doubt
// is reported, not guessed. Extra emails of an already-paired person are dropped.
export function pairProposers(proposalId, namesCell, emailsCell, phonesCell, directory = { emails: new Map(), phones: new Map() }) {
  const names = lines(namesCell);
  const emails = [...new Set(lines(emailsCell).map(email => email.toLowerCase()))];
  const phones = [...new Set(lines(phonesCell).map(phone => phone.replace(/^'/, '')))];
  const people = names.map((name, index) => ({ proposal_id: proposalId, full_name: name, email: null, phone: null, display_order: index + 1 }));
  const warnings = [];
  if (!people.length) {
    if (emails.length || phones.length) warnings.push({ kind: 'no proposer name (not imported)', proposalId, items: [...emails, ...phones] });
    return { people, warnings };
  }
  const byKey = new Map(people.map(person => [personKey(person.full_name), person]));
  if (people.length === 1) {
    const person = people[0];
    person.email = emails.find(email => emailScore(person.full_name, email) > 0) || emails[0] || null;
    person.phone = phones.length ? phones.join(', ') : null;
    return { people, warnings };
  }
  // Emails: the name in the address, then the directory, then an equal count.
  const unused = new Set(emails);
  for (const person of people) {
    const best = [...unused].map(email => [email, emailScore(person.full_name, email)]).filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1])[0];
    if (best) { person.email = best[0]; unused.delete(best[0]); }
  }
  for (const email of [...unused]) {
    const person = byKey.get(directory.emails.get(email));
    if (person) { if (!person.email) person.email = email; unused.delete(email); }
  }
  if (emails.length === people.length && unused.size && people.filter(person => !person.email).length === unused.size) {
    const remaining = emails.filter(email => unused.has(email));
    people.filter(person => !person.email).forEach((person, i) => { person.email = remaining[i]; unused.delete(remaining[i]); });
  }
  // One person and one email left over after the rules above: they belong together.
  const stillWithout = people.filter(person => !person.email);
  if (stillWithout.length === 1 && unused.size === 1) {
    stillWithout[0].email = [...unused][0];
    unused.clear();
  }
  if (unused.size) warnings.push({ kind: 'email not matched to a person (not imported)', proposalId, items: [...unused] });
  // Phones: the directory first, then an equal count of what is left.
  let left = phones.filter(phone => {
    const person = byKey.get(directory.phones.get(phone));
    if (person && !person.phone) { person.phone = phone; return false; }
    return !person;
  });
  const withoutPhone = people.filter(person => !person.phone);
  if (left.length && left.length === withoutPhone.length) {
    withoutPhone.forEach((person, i) => { person.phone = left[i]; });
    left = [];
  }
  if (left.length) warnings.push({ kind: 'phone not matched to a person (not imported)', proposalId, items: left });
  return { people, warnings };
}

// Builds every table's rows from the workbook. Problems stop the import; warnings do not.
export function buildImport(snapshot, { timeZone = 'Asia/Kolkata', newId = randomUUID } = {}) {
  const problems = [], warnings = [];
  const tabs = Object.fromEntries(SOURCE_TABS.map(name => [name, tabRecords(snapshot, name)]));

  // Institutes and domains from Dropdown-lists; "Not Applicable" is no domain.
  const institutes = [], domains = [];
  for (const row of tabs['Dropdown-lists'].records) {
    const code = text(row.Institute), name = text(row.Domain);
    if (code) institutes.push({ code, full_name: text(row['Institute Full Name']) || code });
    if (name && key(name) !== 'not applicable') domains.push({ name });
  }
  const instituteCodes = new Map(institutes.map(row => [key(row.code), row.code]));
  const domainNames = new Map(domains.map(row => [key(row.name), row.name]));
  const institute = (value, where) => {
    if (!text(value)) return null;
    const found = instituteCodes.get(key(value));
    if (!found) problems.push(`${where}: unknown institute "${text(value)}"`);
    return found ?? null;
  };
  const domain = (value, where) => {
    if (!text(value) || key(value) === 'not applicable') return null;
    const found = domainNames.get(key(value));
    if (!found) problems.push(`${where}: unknown domain "${text(value)}"`);
    return found ?? null;
  };

  // Users and their roles (all current roles belong to the Proposal Review module).
  const users = [], userRoles = [];
  const byEmail = new Map(), byName = new Map();
  for (const row of tabs.Users.records) {
    const where = `Users row ${row._row}`;
    const email = key(row.Email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { problems.push(`${where}: invalid email "${text(row.Email)}"`); continue; }
    if (byEmail.has(email)) { problems.push(`${where}: duplicate email ${email}`); continue; }
    const status = key(row.Status) === 'inactive' ? 'inactive' : key(row.Status) === 'active' ? 'active' : null;
    if (!status) problems.push(`${where}: status must be Active or Inactive`);
    const user = { user_id: newId(), email, full_name: text(row.Name), institute_code: institute(row['Institute Name'], where), domain_name: domain(row.Domain, where), status: status || 'inactive' };
    if (!user.full_name) problems.push(`${where}: missing name`);
    users.push(user);
    byEmail.set(email, user);
    const nameKey = key(row.Name);
    byName.set(nameKey, byName.has(nameKey) ? null : user);
    [[row.Role, true], [row['Secondary Role'], false]].forEach(([label, primary]) => {
      if (!text(label)) return;
      const role = roleCode(label);
      if (!role) { problems.push(`${where}: unknown role "${text(label)}"`); return; }
      if (userRoles.some(item => item.user_id === user.user_id && item.role_code === role)) return;
      userRoles.push({ user_id: user.user_id, role_code: role, module_code: role === 'admin' ? null : 'review', is_primary: primary,
        institute_code: role === 'pic' ? user.institute_code : null, domain_name: role === 'ldc' ? user.domain_name : null });
      // A PIC works in both Proposal Review and Development Tracking.
      if (role === 'pic') userRoles.push({ user_id: user.user_id, role_code: 'pic', module_code: 'development', is_primary: false,
        institute_code: user.institute_code, domain_name: null });
    });
    if (!text(row.Role)) problems.push(`${where}: missing role`);
  }
  const userByName = (value, where) => {
    if (!text(value)) return null;
    const found = byName.get(key(value));
    if (found === undefined) problems.push(`${where}: no user named "${text(value)}"`);
    if (found === null) problems.push(`${where}: more than one user is named "${text(value)}"`);
    return found || null;
  };
  const userByEmail = (value, where) => {
    const found = byEmail.get(key(value));
    if (!found) problems.push(`${where}: no user with email "${text(value)}"`);
    return found || null;
  };

  // Proposals and reviewer assignments.
  const proposals = [], assignments = [];
  const proposalById = new Map(), proposalRows = new Map();
  for (const row of tabs.Proposals.records) {
    const where = `Proposals row ${row._row}`;
    const id = text(row['Proposal ID']);
    if (!/^[AB]_[A-Za-z0-9]+$/.test(id)) { problems.push(`${where}: invalid Proposal ID "${id}"`); continue; }
    if (proposalById.has(id)) { problems.push(`${where}: duplicate Proposal ID ${id}`); continue; }
    const set = text(row.Set).replace(/^set\s*/i, '').toUpperCase();
    if (set && set !== id[0]) problems.push(`${where}: Set "${text(row.Set)}" does not match ${id}`);
    const count = wholeNumber(row['No. of Experiments']);
    if (Number.isNaN(count)) problems.push(`${where}: No. of Experiments is not a whole number`);
    const proposal = { proposal_id: id, institute_code: institute(row['Institute Name'], where), domain_name: domain(row.Domain, where),
      lab_name: text(row['Lab/Proposal Name']), declared_experiment_count: Number.isNaN(count) ? null : count,
      proposal_link: cellLink(row, 'Proposal Link') || null, existing_lab_link_1: cellLink(row, 'Existing Lab Link 1') || null,
      existing_lab_link_2: cellLink(row, 'Existing Lab Link 2') || null };
    if (!proposal.institute_code) problems.push(`${where}: missing institute`);
    if (!proposal.domain_name) problems.push(`${where}: missing domain`);
    if (!proposal.lab_name) problems.push(`${where}: missing lab name`);
    if (text(row['Proposal Link']) && !proposal.proposal_link) warnings.push({ kind: 'Proposal Link is not a web address (not imported)', proposalId: id, items: [text(row['Proposal Link'])] });
    proposals.push(proposal);
    proposalById.set(id, proposal);
    proposalRows.set(id, row);
    [['Assigned LDC', 'ldc'], ['Second LDC Reviewer', 'second_ldc'], ['Assistant Reviewer', 'assistant']].forEach(([heading, role]) => {
      const user = userByName(row[heading], `${where} ${heading}`);
      if (user) assignments.push({ proposal_id: id, user_id: user.user_id, assignment_role: role });
    });
  }

  // Final reviews, ratings, rankings, selections and sharing.
  const reviews = [], ratings = [], rankings = [], selections = [], shares = [];
  const reviewedProposals = new Set();
  for (const row of tabs['Completed Reviews'].records) {
    const where = `Completed Reviews row ${row._row}`;
    let reviewId = text(row['Review ID']).toLowerCase();
    const proposal = proposalById.get(text(row['Proposal ID']));
    const reviewer = userByEmail(row['Reviewer Email'], where);
    if (!UUID.test(reviewId)) { problems.push(`${where}: Review ID is not a UUID`); continue; }
    if (reviews.some(review => review.review_id === reviewId)) {
      const replacement = newId();
      warnings.push({ kind: 'Review ID used twice; the later review was given a new ID', proposalId: text(row['Proposal ID']), items: [`${reviewId} → ${replacement}`] });
      reviewId = replacement;
    }
    if (!proposal) { problems.push(`${where}: unknown proposal "${text(row['Proposal ID'])}"`); continue; }
    if (reviewedProposals.has(proposal.proposal_id)) { problems.push(`${where}: second final review for ${proposal.proposal_id}`); continue; }
    reviewedProposals.add(proposal.proposal_id);
    const sourceRow = proposalRows.get(proposal.proposal_id);
    const differs = [['Domain', 'Domain'], ['Institute Name', 'Institute Name'], ['Proposal Name', 'Lab/Proposal Name'], ['LDC', 'Assigned LDC']]
      .filter(([own, theirs]) => text(row[own]) && key(row[own]) !== key(sourceRow[theirs]))
      .map(([own, theirs]) => `${own} "${text(row[own])}" (Proposals: "${text(sourceRow[theirs])}")`);
    if (differs.length) warnings.push({ kind: 'Completed Reviews row disagrees with Proposals; the Proposals value is used', proposalId: proposal.proposal_id, items: differs });
    const submitted = parseTime(row['Submission Date/Time'], timeZone);
    if (!submitted) problems.push(`${where}: unreadable Submission Date/Time "${text(row['Submission Date/Time'])}"`);
    const role = roleCode(row.Role);
    if (!['ldc', 'admin'].includes(role)) problems.push(`${where}: review role must be LDC or Admin`);
    if (wholeNumber(row['Form Version']) !== 2 || wholeNumber(row['Rating Maximum']) !== 6) problems.push(`${where}: only form version 2 on a 1–6 scale is supported`);
    if (!reviewer) continue;
    reviews.push({ review_id: reviewId, proposal_id: proposal.proposal_id, reviewer_user_id: reviewer.user_id, reviewer_role: role || 'ldc',
      submitted_at: submitted?.toISOString() ?? null, comments: text(row['Reviewer Comments / Suggestions']) });
    for (const [code, heading] of RATINGS) {
      const score = wholeNumber(row[heading]);
      if (!(score >= 1 && score <= 6)) problems.push(`${where}: ${heading} must be 1–6`);
      else ratings.push({ review_id: reviewId, criterion_code: code, score });
    }
    const rank = wholeNumber(row.Rank);
    const badRank = rank !== null && (Number.isNaN(rank) || rank < 1);
    if (badRank) problems.push(`${where}: Rank must be blank or a whole number from 1`);
    const mode = key(row['Rank Order Mode']);
    rankings.push({ review_id: reviewId, reviewer_user_id: reviewer.user_id, domain_name: proposal.domain_name, set_code: proposal.proposal_id[0],
      rank: badRank ? null : rank, justification: text(row['Rank Justification']),
      order_mode: mode === 'manual' ? 'manual' : mode === 'auto' ? 'auto' : null,
      ranked_at: parseTime(row['Rank Updated At'], timeZone)?.toISOString() ?? null });
    const selected = key(row.Selected);
    if (selected && !(selected in SELECTIONS)) problems.push(`${where}: Selected must be Yes, No, On Hold or -`);
    const revision = text(row['Selection Revision']);
    selections.push({ proposal_id: proposal.proposal_id, decision: SELECTIONS[selected] ?? null, remarks: text(row.Remarks),
      decided_by: SELECTIONS[selected] ? reviewer.user_id : null, revision: UUID.test(revision) ? revision.toLowerCase() : newId() });
    if (key(row['Shared With Domain']) === 'yes') {
      const sharedBy = userByEmail(row['Shared By'], `${where} Shared By`);
      const shareRevision = text(row['Sharing Revision']);
      if (sharedBy) shares.push({ review_id: reviewId, shared_domain_name: domain(row['Shared Domain'], where) || proposal.domain_name,
        shared_by: sharedBy.user_id, revision: UUID.test(shareRevision) ? shareRevision.toLowerCase() : newId() });
    }
  }
  const reviewIds = new Set(reviews.map(review => review.review_id));

  // Drafts (none exist today, but the tab is read in case some are saved before the switch).
  const drafts = [];
  for (const row of tabs['Draft Reviews'].records) {
    const where = `Draft Reviews row ${row._row}`;
    const draftId = text(row['Draft ID']).toLowerCase();
    const author = userByEmail(row['Reviewer Email'], where);
    const status = DRAFT_STATUSES[key(row.Status)];
    const role = roleCode(row.Role);
    let answers;
    try { answers = JSON.parse(text(row['Answers JSON']) || '{}'); } catch { answers = null; }
    if (!UUID.test(draftId)) problems.push(`${where}: Draft ID is not a UUID`);
    if (!proposalById.has(text(row['Proposal ID']))) problems.push(`${where}: unknown proposal "${text(row['Proposal ID'])}"`);
    if (!status) problems.push(`${where}: unknown status "${text(row.Status)}"`);
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) problems.push(`${where}: Answers JSON is not an object`);
    if (!['ldc', 'admin', 'assistant_reviewer'].includes(role)) problems.push(`${where}: unknown role "${text(row.Role)}"`);
    if (!author || !UUID.test(draftId) || !status || !answers) continue;
    const linkedReview = text(row['Review ID']).toLowerCase();
    drafts.push({ draft_id: draftId, proposal_id: text(row['Proposal ID']), author_user_id: author.user_id, author_role: role,
      answers, status, review_id: reviewIds.has(linkedReview) ? linkedReview : null,
      revision: UUID.test(text(row.Revision)) ? text(row.Revision).toLowerCase() : newId(),
      updated_at: parseTime(row['Updated At'], timeZone)?.toISOString() ?? new Date().toISOString() });
  }

  // Experiments and proposers from Proposal Experiments.
  const experiments = [], people = [];
  const listed = new Set();
  const directory = contactDirectory(tabs['Proposal Experiments'].records.map(row => ({
    names: row['Proposer Name(s)'], emails: row['Proposer Email(s)'], phones: lines(row['Proposer Phone(s)']).map(phone => phone.replace(/^'/, '')).join('\n') })));
  for (const row of tabs['Proposal Experiments'].records) {
    const where = `Proposal Experiments row ${row._row}`;
    const id = text(row['Proposal ID']);
    if (!proposalById.has(id)) { problems.push(`${where}: unknown proposal "${id}"`); continue; }
    if (listed.has(id)) { problems.push(`${where}: ${id} is listed twice`); continue; }
    listed.add(id);
    const titles = experimentTitles(row['List of experiments']);
    const declared = wholeNumber(row['Number of experiments']);
    if (declared !== titles.length) problems.push(`${where}: ${id} says ${text(row['Number of experiments'])} experiments but lists ${titles.length}`);
    titles.forEach((title, index) => experiments.push({ proposal_id: id, title, display_order: index + 1 }));
    const paired = pairProposers(id, row['Proposer Name(s)'], row['Proposer Email(s)'], row['Proposer Phone(s)'], directory);
    people.push(...paired.people);
    warnings.push(...paired.warnings);
  }
  for (const id of proposalById.keys()) if (!listed.has(id)) warnings.push({ kind: 'not in Proposal Experiments (not imported)', proposalId: id, items: [] });
  experiments.sort((a, b) => (a.proposal_id < b.proposal_id ? -1 : a.proposal_id > b.proposal_id ? 1 : a.display_order - b.display_order));

  const data = { institutes, domains, users, userRoles, proposals, assignments, reviews, ratings, rankings, selections, shares, drafts, experiments, people };
  return { data, problems: [...new Set(problems)], warnings };
}

// Tables that hold imported data, children first. Reference rows (modules, roles,
// review criteria) are part of the schema and are never removed.
// Development Tracking's own records are listed first: they refer to the imported
// tables, and are always empty while a replace is still allowed.
export const DATA_TABLES = ['development.status_history', 'development.bulk_actions', 'development.experiment_progress',
  'development.developer_assignments', 'development.plan_items', 'development.plans', 'development.eligibility_overrides',
  'development.pilot_institutes',
  'review.review_shares', 'review.selections', 'review.rankings', 'review.drafts', 'review.review_ratings',
  'review.reviews', 'review.assignments', 'core.experiments', 'core.proposal_people', 'core.proposals', 'core.user_roles',
  'core.users', 'core.domains', 'core.institutes'];

const numbered = rows => rows.map((row, index) => ({ n: index + 1, ...row }));

async function insertJson(client, sql, rows) {
  if (rows.length) await client.query(sql, [JSON.stringify(rows)]);
}

// Loads the rows inside the caller's transaction. Lookups by code and name are done in SQL.
export async function loadImport(client, data) {
  await insertJson(client, `insert into core.institutes (code, full_name)
    select code, full_name from jsonb_to_recordset($1::jsonb) as x(code text, full_name text)`, data.institutes);
  await insertJson(client, `insert into core.domains (name) select name from jsonb_to_recordset($1::jsonb) as x(name text)`, data.domains);
  // Users, proposals and reviews are inserted in sheet order, which sets their list_order.
  await insertJson(client, `insert into core.users (user_id, email, full_name, institute_id, domain_id, status)
    select x.user_id, x.email, x.full_name, i.institute_id, d.domain_id, x.status
      from jsonb_to_recordset($1::jsonb) as x(n integer, user_id uuid, email text, full_name text, institute_code text, domain_name text, status text)
      left join core.institutes i on i.code = x.institute_code left join core.domains d on d.name = x.domain_name
     order by x.n`, numbered(data.users));
  await insertJson(client, `insert into core.user_roles (user_id, role_code, module_code, is_primary, institute_id, domain_id)
    select x.user_id, x.role_code, x.module_code, x.is_primary, i.institute_id, d.domain_id
      from jsonb_to_recordset($1::jsonb) as x(user_id uuid, role_code text, module_code text, is_primary boolean, institute_code text, domain_name text)
      left join core.institutes i on i.code = x.institute_code left join core.domains d on d.name = x.domain_name`, data.userRoles);
  await insertJson(client, `insert into core.proposals (proposal_id, institute_id, domain_id, lab_name, declared_experiment_count, proposal_link, existing_lab_link_1, existing_lab_link_2)
    select x.proposal_id, i.institute_id, d.domain_id, x.lab_name, x.declared_experiment_count, x.proposal_link, x.existing_lab_link_1, x.existing_lab_link_2
      from jsonb_to_recordset($1::jsonb) as x(n integer, proposal_id text, institute_code text, domain_name text, lab_name text, declared_experiment_count integer, proposal_link text, existing_lab_link_1 text, existing_lab_link_2 text)
      join core.institutes i on i.code = x.institute_code join core.domains d on d.name = x.domain_name
     order by x.n`, numbered(data.proposals));
  await insertJson(client, `insert into core.proposal_people (proposal_id, full_name, email, phone, display_order)
    select proposal_id, full_name, email, phone, display_order
      from jsonb_to_recordset($1::jsonb) as x(proposal_id text, full_name text, email text, phone text, display_order smallint)`, data.people);
  // Experiment IDs are handed out in Proposal ID order, then list order.
  await insertJson(client, `insert into core.experiments (proposal_id, title, display_order)
    select e ->> 'proposal_id', e ->> 'title', (e ->> 'display_order')::smallint
      from jsonb_array_elements($1::jsonb) with ordinality as x(e, n)
     order by n`, data.experiments);
  await insertJson(client, `insert into review.assignments (proposal_id, user_id, assignment_role)
    select proposal_id, user_id, assignment_role from jsonb_to_recordset($1::jsonb) as x(proposal_id text, user_id uuid, assignment_role text)`, data.assignments);
  await insertJson(client, `insert into review.reviews (review_id, proposal_id, reviewer_user_id, reviewer_role, submitted_at, comments)
    select review_id, proposal_id, reviewer_user_id, reviewer_role, submitted_at, comments
      from jsonb_to_recordset($1::jsonb) as x(n integer, review_id uuid, proposal_id text, reviewer_user_id uuid, reviewer_role text, submitted_at timestamptz, comments text)
     order by x.n`, numbered(data.reviews));
  await insertJson(client, `insert into review.review_ratings (review_id, criterion_code, score)
    select review_id, criterion_code, score from jsonb_to_recordset($1::jsonb) as x(review_id uuid, criterion_code text, score smallint)`, data.ratings);
  await insertJson(client, `insert into review.rankings (review_id, reviewer_user_id, domain_id, set_code, rank, justification, order_mode, ranked_at)
    select x.review_id, x.reviewer_user_id, d.domain_id, x.set_code, x.rank, x.justification, x.order_mode, x.ranked_at
      from jsonb_to_recordset($1::jsonb) as x(review_id uuid, reviewer_user_id uuid, domain_name text, set_code char(1), rank integer, justification text, order_mode text, ranked_at timestamptz)
      join core.domains d on d.name = x.domain_name`, data.rankings);
  await insertJson(client, `insert into review.selections (proposal_id, decision, remarks, decided_by, revision)
    select proposal_id, decision, remarks, decided_by, revision
      from jsonb_to_recordset($1::jsonb) as x(proposal_id text, decision text, remarks text, decided_by uuid, revision uuid)`, data.selections);
  await insertJson(client, `insert into review.review_shares (review_id, shared_domain_id, shared_by, revision)
    select x.review_id, d.domain_id, x.shared_by, x.revision
      from jsonb_to_recordset($1::jsonb) as x(review_id uuid, shared_domain_name text, shared_by uuid, revision uuid)
      join core.domains d on d.name = x.shared_domain_name`, data.shares);
  await insertJson(client, `insert into review.drafts (draft_id, proposal_id, author_user_id, author_role, answers, status, review_id, revision, updated_at)
    select draft_id, proposal_id, author_user_id, author_role, answers, status, review_id, revision, updated_at
      from jsonb_to_recordset($1::jsonb) as x(draft_id uuid, proposal_id text, author_user_id uuid, author_role text, answers jsonb, status text, review_id uuid, revision uuid, updated_at timestamptz)`, data.drafts);
}

// Compares the database with what was built from the workbook. Every check must pass.
export async function checkImport(client, data) {
  const one = async (sql, params) => (await client.query(sql, params)).rows[0];
  const checks = [];
  const check = (name, expected, actual) => checks.push({ name, expected, actual, ok: JSON.stringify(expected) === JSON.stringify(actual) });
  const counts = [['core.institutes', data.institutes], ['core.domains', data.domains], ['core.users', data.users], ['core.user_roles', data.userRoles],
    ['core.proposals', data.proposals], ['core.proposal_people', data.people], ['core.experiments', data.experiments], ['review.assignments', data.assignments],
    ['review.reviews', data.reviews], ['review.review_ratings', data.ratings], ['review.rankings', data.rankings], ['review.selections', data.selections],
    ['review.review_shares', data.shares], ['review.drafts', data.drafts]];
  for (const [table, rows] of counts) check(`Rows in ${table}`, rows.length, (await one(`select count(*)::int as n from ${table}`)).n);

  const sorted = entries => Object.fromEntries(entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  const tally = (rows, field) => {
    const counts = {};
    for (const row of rows) { const k = String(row[field] ?? 'pending'); counts[k] = (counts[k] || 0) + 1; }
    return sorted(Object.entries(counts));
  };
  const dbTally = async sql => sorted((await client.query(sql)).rows.map(row => [String(row.k), row.n]));
  check('Selection totals', tally(data.selections, 'decision'), await dbTally("select coalesce(decision, 'pending') as k, count(*)::int as n from review.selections group by 1"));
  check('Ranked reviews per reviewer, domain and set',
    tally(data.rankings.filter(r => r.rank).map(r => ({ k: `${r.reviewer_user_id}|${r.domain_name}|${r.set_code}` })), 'k'),
    await dbTally("select r.reviewer_user_id || '|' || d.name || '|' || r.set_code as k, count(*)::int as n from review.rankings r join core.domains d using (domain_id) where r.rank is not null group by 1"));
  const scores = data.reviews.map(review => [review.review_id, data.ratings.filter(r => r.review_id === review.review_id && r.criterion_code !== 'overall_rating').reduce((sum, r) => sum + r.score, 0)]);
  check('Overall score out of 42 for every review', sorted(scores),
    await dbTally("select rr.review_id::text as k, sum(rr.score)::int as n from review.review_ratings rr join review.review_criteria c using (criterion_code) where c.counts_toward_score group by 1"));
  check('Experiments per proposal', tally(data.experiments, 'proposal_id'),
    await dbTally('select proposal_id as k, count(*)::int as n from core.experiments group by 1'));
  check('Experiment IDs run from EXP-0001 without gaps', data.experiments.length,
    (await one("select count(*)::int as n from core.experiments where experiment_id = 'EXP-' || lpad(substr(experiment_id, 5)::int::text, 4, '0') and substr(experiment_id, 5)::int between 1 and $1", [data.experiments.length])).n);
  check('Proposals with one assigned LDC', data.assignments.filter(a => a.assignment_role === 'ldc').length,
    (await one("select count(*)::int as n from review.assignments where assignment_role = 'ldc'")).n);

  // Field-by-field comparison for a sample of 20 proposals (all of them if fewer).
  const sample = [...data.proposals].sort((a, b) => (a.proposal_id < b.proposal_id ? -1 : 1)).filter((_, i, all) => all.length <= 20 || i % Math.ceil(all.length / 20) === 0);
  const mismatched = [];
  for (const expected of sample) {
    const actual = await one(`select p.lab_name, i.code as institute_code, d.name as domain_name, p.declared_experiment_count, p.proposal_link, p.existing_lab_link_1, p.existing_lab_link_2,
        s.decision, coalesce(s.remarks, '') as remarks, r.comments
      from core.proposals p join core.institutes i using (institute_id) join core.domains d using (domain_id)
      left join review.selections s using (proposal_id) left join review.reviews r using (proposal_id) where p.proposal_id = $1`, [expected.proposal_id]);
    const selection = data.selections.find(s => s.proposal_id === expected.proposal_id);
    const review = data.reviews.find(r => r.proposal_id === expected.proposal_id);
    const want = { lab_name: expected.lab_name, institute_code: expected.institute_code, domain_name: expected.domain_name, declared_experiment_count: expected.declared_experiment_count,
      proposal_link: expected.proposal_link, existing_lab_link_1: expected.existing_lab_link_1, existing_lab_link_2: expected.existing_lab_link_2,
      decision: selection?.decision ?? null, remarks: selection?.remarks ?? '', comments: review?.comments ?? null };
    if (JSON.stringify(want) !== JSON.stringify(actual)) mismatched.push(expected.proposal_id);
  }
  check(`Field-by-field match for ${sample.length} sampled proposals`, [], mismatched);
  const order = async sql => (await client.query(sql)).rows.map(row => row.k);
  check('Users, proposals and reviews keep sheet order',
    [data.users.map(u => u.email), data.proposals.map(p => p.proposal_id), data.reviews.map(r => r.review_id)],
    [await order('select email as k from core.users order by list_order'), await order('select proposal_id as k from core.proposals order by list_order'),
      await order('select review_id::text as k from review.reviews order by list_order')]);
  return checks;
}
