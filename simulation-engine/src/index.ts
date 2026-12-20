import { createVerifier } from './auth.js';
import { loadConfig } from './config.js';
import { Database } from './db.js';
import { Engine } from './engine.js';
import { createHttpServer } from './http.js';
import { Leader } from './leader.js';
import { log } from './log.js';
import { RealtimeHub } from './realtime.js';

const config = loadConfig();
const db = new Database(config);
const verify = createVerifier(config);

const newEngine = () => new Engine(db, (id, msg) => hub.broadcast(id, msg), config.BASE_TICK_MS);
let engine = newEngine();

const leader: Leader = new Leader(config, {
  acquired: () => engine.recoverAll(),
  lost: async () => {
    log.warn('kepemimpinan hilang, semua loop dihentikan');
    const old = engine;
    engine = newEngine();
    await old.stopAll();
    hub.disconnectAll();
  },
  order: (payload) => hub.publishOrder(payload),
});

const server = createHttpServer(config, () => engine, verify, () => leader.active);
const hub = new RealtimeHub(server, db, verify, config.WEB_ORIGINS, () => leader.active);

server.listen(config.PORT, () => log.info('engine mendengarkan', { port: config.PORT }));
void leader.run();

// Status sesi TIDAK diubah saat mati: engine berikutnya melanjutkan dari tick terakhir.
let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info('engine berhenti', { signal });
  setTimeout(() => process.exit(1), 10_000).unref();
  await engine.stopAll();
  hub.close();
  server.close();
  await leader.close();
  await db.pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
