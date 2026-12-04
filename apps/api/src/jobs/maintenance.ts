import { config } from '../config.js';
import { createDatabase } from '../db/database.js';
import { runRetention } from './retention.js';

const db = createDatabase(config.databaseUrl, config.databaseSsl);
try {
  await runRetention(db);
} finally {
  await db.destroy();
}
