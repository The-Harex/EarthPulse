import { buildPersistedApp } from './persistedApp.js';
import { config } from './config.js';
import { createDatabase } from './db/database.js';
import { runMigrations } from './db/migrator.js';
import { startProductionIngestion } from './ingestion/productionIngestion.js';

try {
  const db = createDatabase(config.databaseUrl, config.databaseSsl);
  if (config.autoMigrate) {
    await runMigrations(db);
  }
  const app = buildPersistedApp({ db, ownsDb: false });
  const stopIngestion = startProductionIngestion(db);
  app.addHook('onClose', async () => {
    await stopIngestion();
    await db.destroy();
  });
  await app.listen({ port: config.port, host: '0.0.0.0' });
} catch (error) {
  console.error(error);
  process.exit(1);
}
