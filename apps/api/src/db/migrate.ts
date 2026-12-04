import { config } from '../config.js';
import { createDatabase } from './database.js';
import { runMigrations } from './migrator.js';

const db = createDatabase(config.databaseUrl, config.databaseSsl);
try {
  await runMigrations(db);
  process.stdout.write('Earth Pulse database migration completed.\n');
} finally {
  await db.destroy();
}
