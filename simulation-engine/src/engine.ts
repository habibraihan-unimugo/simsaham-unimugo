import type { Database, ControlAction } from './db.js';
import { log } from './log.js';
import { SessionRunner, type Broadcast } from './session-runner.js';

/** Mengelola seluruh sesi. Setiap sesi punya loop, antrean, dan state sendiri. */
export class Engine {
  private runners = new Map<string, Promise<SessionRunner>>();

  constructor(
    private readonly db: Database,
    private readonly broadcast: Broadcast,
    private readonly baseTickMs: number,
  ) {}

  /** Crash recovery: lanjutkan semua sesi yang statusnya masih RUNNING di database. */
  async recoverAll(): Promise<void> {
    const ids = await this.db.runningSessionIds();
    for (const id of ids) {
      const runner = await this.runner(id);
      await this.db.markRecovered(id);
      runner.sync();
      log.info('sesi dipulihkan', { sessionId: id });
    }
  }

  async control(sessionId: string, actor: string, action: ControlAction | 'STEP', opts: { speed?: number; clearHistory?: boolean }) {
    const runner = await this.runner(sessionId);
    const result = await runner.control(actor, action, opts);
    log.info('kontrol sesi', { sessionId, actor, action, ...opts, ...result });
    return result;
  }

  async stopAll(): Promise<void> {
    const runners = await Promise.allSettled(this.runners.values());
    this.runners.clear();
    await Promise.all(runners.map((r) => (r.status === 'fulfilled' ? r.value.stop() : undefined)));
  }

  private runner(sessionId: string): Promise<SessionRunner> {
    let p = this.runners.get(sessionId);
    if (!p) {
      p = SessionRunner.load(this.db, this.broadcast, this.baseTickMs, sessionId);
      this.runners.set(sessionId, p);
      p.catch(() => this.runners.delete(sessionId));
    }
    return p;
  }
}
