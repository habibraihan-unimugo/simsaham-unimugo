import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { CommitResult, ControlAction, SessionState } from '../../simulation-engine/src/db.js';
import type { StockTick } from '../../simulation-engine/src/market/generator.js';

export interface Env {
  SESSION: DurableObjectNamespace<import('./session.js').SessionObject>;
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY: string;
  /** Alamat web lain yang boleh memanggil engine. Hanya dipakai saat pengembangan. */
  WEB_ORIGINS?: string;
  BASE_TICK_MS: string;
  TICKS_PER_ALARM: string;
}

/** Order yang berubah sejak tick sebelumnya, siap diteruskan ke pemiliknya dan dosen. */
export type OrderEvent = { runNo: number; studentId: string } & Record<string, unknown>;

/** Penolakan yang disengaja, dengan pesan yang siap ditampilkan ke pengguna. */
export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const supabaseUrl = (env: Env) => env.SUPABASE_URL.replace(/\/+$/, '');

/** Fungsi engine di database, dipanggil lewat Data API dengan secret key. */
export class EngineDb {
  private readonly url: string;
  private readonly headers: Record<string, string>;

  constructor(env: Env) {
    this.url = `${supabaseUrl(env)}/rest/v1/rpc/`;
    const key = env.SUPABASE_SECRET_KEY;
    this.headers = { 'Content-Type': 'application/json', apikey: key };
    // Kunci service_role lama berupa JWT dan harus dikirim juga sebagai Bearer.
    if (key.startsWith('eyJ')) this.headers['Authorization'] = `Bearer ${key}`;
  }

  private async rpc<T>(fn: string, args: object): Promise<T> {
    const res = await fetch(this.url + fn, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (res.ok) return (text ? JSON.parse(text) : null) as T;
    let body: { code?: string; message?: string } = {};
    try {
      body = JSON.parse(text);
    } catch {}
    if (body.code?.startsWith('SM')) throw new EngineError(body.message ?? 'Ditolak', Number(body.code.slice(2)));
    throw new Error(`${fn}: HTTP ${res.status} ${body.code ?? ''} ${body.message ?? text.slice(0, 200)}`);
  }

  async loadSession(id: string): Promise<SessionState> {
    const s = await this.rpc<SessionState | null>('engine_load_session', { p_session: id });
    if (!s) throw new EngineError('Sesi tidak ditemukan', 404);
    return s;
  }

  sessionAccess(userId: string, sessionId: string) {
    return this.rpc<{ name: string; role: 'lecturer' | 'student' | null } | null>('engine_session_access', {
      p_user: userId,
      p_session: sessionId,
    });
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
  }) {
    return this.rpc<CommitResult & { orders: OrderEvent[] }>('engine_commit_tick', {
      p_session: t.sessionId,
      p_run_no: t.runNo,
      p_seq: t.seq,
      p_bucket: new Date(t.bucket).toISOString(),
      p_new_sim_time: new Date(t.newSimTime).toISOString(),
      p_ticks: t.ticks,
      p_latent: t.latent,
      p_step_actor: t.stepActor,
    });
  }

  control(sessionId: string, actor: string, action: ControlAction, speed?: number, clearHistory = false) {
    return this.rpc<OrderEvent[]>('engine_control', {
      p_session: sessionId,
      p_actor: actor,
      p_action: action,
      p_speed: speed ?? null,
      p_clear_history: clearHistory,
    });
  }

  nimLookup(nim: string) {
    return this.rpc<{ email: string; name: string; userId: string | null } | null>('engine_nim_lookup', { p_nim: nim });
  }

  markRecovered(sessionId: string) {
    return this.rpc<null>('engine_mark_recovered', { p_session: sessionId });
  }
}

export interface Identity {
  userId: string;
  /** Kedaluwarsa token, epoch detik. */
  exp: number;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Memverifikasi access token Supabase Auth lewat JWKS proyek. */
export async function verifyToken(env: Env, token: string): Promise<Identity> {
  const issuer = `${supabaseUrl(env)}/auth/v1`;
  jwks ??= createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  const { payload } = await jwtVerify(token, jwks, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'] });
  if (!payload.sub || !payload.exp) throw new Error('Token tidak lengkap');
  return { userId: payload.sub, exp: payload.exp };
}
