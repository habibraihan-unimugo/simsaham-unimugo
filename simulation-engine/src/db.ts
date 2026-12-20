import pg from 'pg';
import type { Config } from './config.js';
import type { StockState, StockTick } from './market/generator.js';

export type SessionStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'ENDED' | 'ARCHIVED';
export type ControlAction = 'START' | 'RESUME' | 'PAUSE' | 'SET_SPEED' | 'RESET' | 'END' | 'ARCHIVE';

export interface SessionState {
  id: string;
  name: string;
  status: SessionStatus;
  speed: number;
  runNo: number;
  seq: number;
  simTime: string;
  simEnd: string;
  seed: string;
  latent: Record<string, number>;
  stocks: StockState[];
}

export interface CommitResult {
  serverTime: string;
  status: SessionStatus;
  newDay: boolean;
}

/** Penolakan yang disengaja oleh fungsi engine.* di database (kode SMxxx). */
export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function clientConfig(config: Config): pg.ClientConfig {
  return {
    connectionString: config.DATABASE_URL,
    keepAlive: true,
    connectionTimeoutMillis: 10_000,
    ssl:
      config.DATABASE_SSL === 'true'
        ? config.DATABASE_CA_CERT
          ? { ca: config.DATABASE_CA_CERT.replace(/\\n/g, '\n') }
          : { rejectUnauthorized: false }
        : undefined,
  };
}

export class Database {
  readonly pool: pg.Pool;

  constructor(config: Config) {
    this.pool = new pg.Pool({ ...clientConfig(config), max: 10, statement_timeout: 10_000 });
    this.pool.on('error', () => {}); // koneksi idle yang putus diganti otomatis oleh pool
  }

  private async one<T>(sql: string, params: unknown[]): Promise<T> {
    try {
      const { rows } = await this.pool.query<{ r: T }>(sql, params);
      return rows[0]?.r as T;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code?.startsWith('SM')) throw new EngineError((err as Error).message, Number(code.slice(2)));
      throw err;
    }
  }

  async loadSession(id: string): Promise<SessionState> {
    const s = await this.one<SessionState | null>('select engine.load_session($1) as r', [id]);
    if (!s) throw new EngineError('Sesi tidak ditemukan', 404);
    return s;
  }

  async runningSessionIds(): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `select id from public.simulation_sessions where status = 'RUNNING'`,
    );
    return rows.map((r) => r.id);
  }

  sessionAccess(userId: string, sessionId: string) {
    return this.one<{ name: string; role: 'lecturer' | 'student' | null } | undefined>(
      'select engine.session_access($1, $2) as r',
      [userId, sessionId],
    );
  }

  commitTick(t: {
    sessionId: string;
    runNo: number;
    seq: number;
    bucket: number;
    newSimTime: number;
    ticks: StockTick[];
    latent: Record<string, number>;
    stepActor: string | null;
  }): Promise<CommitResult> {
    return this.one('select engine.commit_tick($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8) as r', [
      t.sessionId,
      t.runNo,
      t.seq,
      new Date(t.bucket).toISOString(),
      new Date(t.newSimTime).toISOString(),
      JSON.stringify(t.ticks),
      JSON.stringify(t.latent),
      t.stepActor,
    ]);
  }

  async control(sessionId: string, actor: string, action: ControlAction, speed?: number, clearHistory = false) {
    await this.one('select engine.control($1, $2, $3, $4, $5) as r', [sessionId, actor, action, speed ?? null, clearHistory]);
  }

  async markRecovered(sessionId: string) {
    await this.one('select engine.mark_recovered($1) as r', [sessionId]);
  }
}
