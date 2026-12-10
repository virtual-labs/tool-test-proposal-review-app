// Applies the SQL files in db/migrations to the database, in name order, once each.
// Usage: npm run db:migrate            apply any files not yet applied
//        npm run db:migrate -- --status   list applied and pending files only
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
  return { connectionString: parsed.toString(), ssl: { ca, rejectUnauthorized: true }, application_name: 'vlabs-db-migrate' };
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
    const sql = await readFile(new URL(filename, MIGRATIONS), 'utf8');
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
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
