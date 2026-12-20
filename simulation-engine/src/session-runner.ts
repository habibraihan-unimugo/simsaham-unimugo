import { EngineError, type ControlAction, type Database, type SessionState } from './db.js';
import { log } from './log.js';
import { isNewDay, nextBucket, TICK_SIM_MS } from './market/clock.js';
import { generateTick } from './market/generator.js';

export interface TickMessage {
  type: 'tick';
  runNo: number;
  seq: number;
  /** Awal menit pasar (epoch detik) = timestamp candle 1m. */
  bucket: number;
  simTime: string;
  serverTime: string;
  newDay: boolean;
  /** symbol -> [open, high, low, close, volume pasar] */
  quotes: Record<string, [number, number, number, number, number]>;
}

export interface SessionMessage {
  type: 'session';
  status: SessionState['status'];
  speed: number;
  runNo: number;
  seq: number;
  simTime: string;
  serverTime: string;
}

export type Broadcast = (sessionId: string, message: TickMessage | SessionMessage) => void;

const MAX_BACKOFF_MS = 5_000;

/**
 * Game loop satu sesi. Database adalah sumber kebenaran: state di memori baru maju
 * SETELAH tick ter-commit, dan siaran baru dikirim SETELAH itu. Klien karenanya tidak
 * pernah melihat harga yang bisa hilang saat engine mati.
 */
export class SessionRunner {
  private queue: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private nextAt = 0;
  private failures = 0;
  private stopped = false;

  private constructor(
    private readonly db: Database,
    private readonly broadcast: Broadcast,
    private readonly baseTickMs: number,
    private state: SessionState,
  ) {}

  static async load(db: Database, broadcast: Broadcast, baseTickMs: number, sessionId: string): Promise<SessionRunner> {
    return new SessionRunner(db, broadcast, baseTickMs, await db.loadSession(sessionId));
  }

  get finished(): boolean {
    return this.state.status === 'ENDED' || this.state.status === 'ARCHIVED';
  }

  /** Mulai / sesuaikan loop dengan status dan kecepatan terkini. */
  sync(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped || this.state.status !== 'RUNNING') return;
    this.nextAt = Date.now() + this.interval;
    this.arm();
  }

  async control(actor: string, action: ControlAction | 'STEP', opts: { speed?: number; clearHistory?: boolean }) {
    return this.exclusive(async () => {
      if (this.stopped) throw new EngineError('Mesin simulasi sedang berpindah, coba lagi', 503);
      // Selalu mulai dari state tersimpan, bukan dari ingatan proses.
      this.state = await this.db.loadSession(this.state.id);
      if (action === 'STEP') {
        await this.tick(actor);
      } else {
        await this.db.control(this.state.id, actor, action, opts.speed, opts.clearHistory);
        this.state = await this.db.loadSession(this.state.id);
        this.failures = 0;
        this.announce();
      }
      this.sync();
      return { status: this.state.status, speed: this.state.speed, seq: this.state.seq, runNo: this.state.runNo };
    });
  }

  /** Berhenti tanpa mengubah status di database, agar engine berikutnya melanjutkan. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.sync();
    await this.queue.catch(() => {});
  }

  private get interval(): number {
    return this.baseTickMs / this.state.speed;
  }

  private arm(): void {
    this.timer = setTimeout(() => void this.onTimer(), Math.max(0, this.nextAt - Date.now()));
  }

  private async onTimer(): Promise<void> {
    const fired = this.timer;
    await this.exclusive(async () => {
      // Perintah dosen yang menyela sudah memasang timer baru; timer ini kedaluwarsa.
      if (this.timer !== fired || this.stopped || this.state.status !== 'RUNNING') return;
      try {
        await this.tick(null);
        this.failures = 0;
        // Jadwal tetap (bukan "selesai + interval") agar tidak melar. Bila tertinggal,
        // tick yang terlewat tidak dikejar beruntun; pasar hanya melambat sesaat.
        this.nextAt = Math.max(this.nextAt + this.interval, Date.now());
      } catch (err) {
        await this.recover(err);
      }
      if (this.stopped || this.state.status !== 'RUNNING') this.timer = null;
      else this.arm();
    });
  }

  /** Hasil commit yang gagal bisa saja sudah tersimpan, jadi state dimuat ulang, bukan ditebak. */
  private async recover(err: unknown): Promise<void> {
    this.failures++;
    const delay = Math.min(MAX_BACKOFF_MS, 250 * 2 ** Math.min(this.failures - 1, 5));
    this.nextAt = Date.now() + delay;
    log.error('tick gagal', { sessionId: this.state.id, seq: this.state.seq + 1, failures: this.failures, err });
    try {
      this.state = await this.db.loadSession(this.state.id);
    } catch (e) {
      log.error('gagal memuat ulang state', { sessionId: this.state.id, err: e });
    }
  }

  private async tick(stepActor: string | null): Promise<void> {
    const s = this.state;
    const simTime = Date.parse(s.simTime);
    const bucket = nextBucket(simTime);
    const newSimTime = bucket + TICK_SIM_MS;
    const seq = s.seq + 1;
    const { ticks, latent } = generateTick({
      seed: s.seed,
      seq,
      bucket,
      newDay: isNewDay(bucket, simTime),
      stocks: s.stocks,
      latent: s.latent,
    });

    const result = await this.db.commitTick({
      sessionId: s.id,
      runNo: s.runNo,
      seq,
      bucket,
      newSimTime,
      ticks,
      latent,
      stepActor,
    });

    const simIso = new Date(newSimTime).toISOString();
    this.state = {
      ...s,
      seq,
      simTime: simIso,
      latent,
      status: result.status,
      stocks: s.stocks.map((k, i) => ({ ...k, price: ticks[i]!.c, prevClose: result.newDay ? k.price : k.prevClose })),
    };
    this.broadcast(s.id, {
      type: 'tick',
      runNo: s.runNo,
      seq,
      bucket: bucket / 1000,
      simTime: simIso,
      serverTime: result.serverTime,
      newDay: result.newDay,
      quotes: Object.fromEntries(ticks.map((t) => [t.s, [t.o, t.h, t.l, t.c, t.v]])),
    });
    if (result.status !== s.status) this.announce();
  }

  private announce(): void {
    const { id, status, speed, runNo, seq, simTime } = this.state;
    this.broadcast(id, { type: 'session', status, speed, runNo, seq, simTime, serverTime: new Date().toISOString() });
  }

  /** Tick dan perintah dosen untuk sesi yang sama tidak pernah berjalan bersamaan. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }
}
