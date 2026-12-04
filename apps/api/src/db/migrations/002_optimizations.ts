import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../types.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`ALTER TABLE provider_state ADD COLUMN IF NOT EXISTS etag text`.execute(db);
  await sql`ALTER TABLE provider_state ADD COLUMN IF NOT EXISTS last_modified text`.execute(db);
  await sql`DROP INDEX IF EXISTS earth_events_provider_idx`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS earth_events_started_at_idx ON earth_events (started_at DESC, id)`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS earth_events_status_started_idx ON earth_events (status, started_at DESC, id)`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS earth_events_provider_status_seen_idx ON earth_events (provider, status, last_seen_at)`.execute(db);
}
