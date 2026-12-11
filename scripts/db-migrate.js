// Applies the SQL files in db/migrations to the database, in name order, once each.
// Usage: npm run db:migrate            apply any files not yet applied
//        npm run db:migrate:status       list applied and pending files only
// Needs DATABASE_MIGRATION_URL (Supabase session pooler, port 5432) and
// DATABASE_CA_CERT (path to Supabase's SSL certificate) in .env.local or .env.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const MIGRATIONS = new URL('../db/migrations/', import.meta.url);

export function connectionConfig(url, caPath, ca) {
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set. Add it to .env.local or .env.');
  if (!caPath) throw new Error('DATABASE_CA_CERT is not set. Download the SSL certificate from Supabase and give its path in .env.local or .env.');
  const parsed = new URL(url);
  // SSL settings come only from the certificate below, never from the URL.
  for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) parsed.searchParams.delete(key);
  return { connectionString: parsed.toString(), ssl: { ca, rejectUnauthorized: true }, application_name: 'vlabs-db-migrate',
    connectionTimeoutMillis: 30000 };
}

// Network failures can arrive as a list of attempts with an empty message; show each one.
export function describeError(error) {
  const parts = [];
  const add = item => {
    const where = item?.address ? ` (${item.address}${item.port ? `:${item.port}` : ''})` : '';
    const text = [item?.code, item?.message].filter(Boolean).join(' ');
    if (text) parts.push(`${text}${where}`);
  };
  add(error);
  (error?.errors || []).forEach(add);
  if (error?.cause) add(error.cause);
  const message = [...new Set(parts)].join('; ') || String(error) || 'Unknown error';
  const hints = [];
  if (/ETIMEDOUT|timeout/i.test(message)) hints.push('The database did not answer in time. Check the host and port (5432 for DATABASE_MIGRATION_URL) and that this network allows the connection.');
  if (/ENOTFOUND|EAI_AGAIN/i.test(message)) hints.push('The host name in DATABASE_MIGRATION_URL could not be found. Copy it again from Supabase.');
  if (/ECONNREFUSED/i.test(message)) hints.push('The connection was refused. Check the port in DATABASE_MIGRATION_URL.');
  if (/password authentication failed|SASL/i.test(message)) hints.push('The database password in DATABASE_MIGRATION_URL is not accepted. Check it, and percent-encode special characters.');
  if (/self[- ]signed|certificate|CERT_/i.test(message)) hints.push('The SSL certificate check failed. Check that DATABASE_CA_CERT points to the certificate downloaded from this Supabase project.');
  return [message, ...hints].join('\n');
}

export async function pendingMigrations(client) {
  await client.query('create schema if not exists app');
  await client.query(`create table if not exists app.schema_migrations (
    filename text primary key, checksum text not null, applied_at timestamptz not null default now())`);
  const applied = new Map((await client.query('select filename, checksum from app.schema_migrations')).rows
    .map(row => [row.filename, row.checksum]));
  const files = (await readdir(MIGRATIONS)).filter(name => /^\d{4}_[\w-]+\.sql$/.test(name)).sort();
  const result = [];
  for (const filename of files) {
    // Git on Windows may check files out with CRLF line endings; the checksum is taken on LF
    // so the same file gives the same checksum on every machine.
    const sql = (await readFile(new URL(filename, MIGRATIONS), 'utf8')).replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(filename)) {
      if (applied.get(filename) !== checksum) {
        throw new Error(`${filename} was changed after it was applied. Add a new migration file instead of editing it.`);
      }
      continue;
    }
    result.push({ filename, sql, checksum });
  }
  return { applied: [...applied.keys()].sort(), pending: result };
}

export async function applyMigrations(client, log = console.log) {
  const { applied, pending } = await pendingMigrations(client);
  log(`${applied.length} already applied, ${pending.length} to apply.`);
  for (const migration of pending) {
    await client.query('begin');
    try {
      await client.query(migration.sql);
      await client.query('insert into app.schema_migrations (filename, checksum) values ($1, $2)',
        [migration.filename, migration.checksum]);
      await client.query('commit');
      log(`Applied ${migration.filename}`);
    } catch (error) {
      await client.query('rollback');
      throw new Error(`${migration.filename} failed and was rolled back: ${error.message}`, { cause: error });
    }
  }
  return pending.length;
}

async function main() {
  const caPath = process.env.DATABASE_CA_CERT;
  const ca = caPath ? await readFile(caPath, 'utf8') : undefined;
  const client = new pg.Client(connectionConfig(process.env.DATABASE_MIGRATION_URL, caPath, ca));
  console.log('Connecting to the database…');
  await client.connect();
  try {
    if (process.argv.includes('--status')) {
      const { applied, pending } = await pendingMigrations(client);
      applied.forEach(name => console.log(`applied  ${name}`));
      pending.forEach(({ filename }) => console.log(`pending  ${filename}`));
    } else {
      await applyMigrations(client);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(`ERROR  ${describeError(error)}`); process.exitCode = 1; });
}
