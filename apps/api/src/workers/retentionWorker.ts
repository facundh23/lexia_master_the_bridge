import cron from 'node-cron';
import { createDb } from '@lexia/db';
import { runRetention } from '../privacy/retention.js';
import { getExternalStores } from '../privacy/stores.js';

/**
 * Worker de retención (SPEC 07): purga por plazo y reintento de borrados de cuenta pendientes.
 * Se ejecuta al arrancar y cada día a las 03:00. `--once` ejecuta una vez y termina.
 */
const db = createDb(process.env.DATABASE_URL ?? '');

async function run(): Promise<void> {
  const result = await runRetention(new Date(), { db, stores: getExternalStores() });
  console.log('[retention-worker]', JSON.stringify(result));
}

if (process.argv.includes('--once')) {
  run()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[retention-worker]', err);
      process.exit(1);
    });
} else {
  run().catch((err) => console.error('[retention-worker]', err));
  cron.schedule('0 3 * * *', () => {
    run().catch((err) => console.error('[retention-worker]', err));
  });
  console.log('[retention-worker] Iniciado. Purga diaria a las 03:00.');
}
