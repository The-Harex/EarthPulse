import { Migrator, type Kysely, type Migration, type MigrationProvider } from 'kysely';
import type { DatabaseSchema } from './types.js';
import { up as up001 } from './migrations/001_initial.js';
import { up as up002 } from './migrations/002_optimizations.js';

const migrations: Record<string, Migration> = {
  '001_initial': { up: (db) => up001(db as Kysely<DatabaseSchema>) },
  '002_optimizations': { up: (db) => up002(db as Kysely<DatabaseSchema>) },
};

const provider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};

export async function runMigrations(db: Kysely<DatabaseSchema>) {
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error;
  return results ?? [];
}
