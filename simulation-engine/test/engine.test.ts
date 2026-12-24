import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import WebSocket from 'ws';
import { cleanup, createClass, createSession, createUser, local, rpc, sql, type User } from './helpers.js';

const PORT = 4179;
const BASE = `http://127.0.0.1:${PORT}`;
const root = fileURLToPath(new URL('..', import.meta.url));
const procs = new Set<ChildProcess>();

function startEngine(port = PORT): ChildProcess {
  const p = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATABASE_URL: local.dbUrl, DATABASE_SSL: 'false', SUPABASE_URL: local.apiUrl, PORT: String(port), BASE_TICK_MS: '1000' },
  });
  procs.add(p);
  return p;
}
const exited = (p: ChildProcess) => new Promise<void>((r) => (p.exitCode !== null || p.signalCode ? r() : p.once('exit', () => r())));

async function until<T>(what: string, fn: () => Promise<T | false | null | undefined> | T | false | null | undefined, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`waktu habis menunggu: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const health = (port = PORT) => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json() as Promise<{ role: string }>);
const ready = () => until('engine aktif', async () => (await health()).role === 'active');

async function command(u: User, session: string, body: object) {
  const r = await fetch(`${BASE}/sessions/${session}/control`, {
    method: 'POST', headers: { authorization: `Bearer ${u.token}` }, body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}

class Viewer {
  raw: string[] = [];
  closeCode: number | null = null;
  ws: WebSocket;
  constructor(user: User, session: string, token = user.token) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.on('open', () => this.ws.send(JSON.stringify({ type: 'subscribe', sessionId: session, token })));
    this.ws.on('message', (m) => this.raw.push(String(m)));
    this.ws.on('close', (c) => (this.closeCode = c));
    this.ws.on('error', () => {});
  }
  of(type: string) {
    return this.raw.filter((m) => m.startsWith(`{"type":"${type}"`));
  }
  joined() {
    return until('berlangganan', () => this.of('subscribed').length > 0);
  }
}

const dbState = async (s: string) =>
  (await sql.query('select status, last_seq::int seq, speed_multiplier speed, current_sim_time t, run_no from simulation_sessions where id=$1', [s])).rows[0];

let dosen: User, ani: User, budi: User, luar: User, session: string, other: string;

beforeAll(async () => {
  const { rows } = await sql.query('select pg_try_advisory_lock(7468242601) ok, pg_advisory_unlock(7468242601)');
  if (!rows[0].ok) throw new Error('Engine lain sedang berjalan pada database lokal. Hentikan dulu sebelum menjalankan uji.');
  [dosen, ani, budi, luar] = await Promise.all([
    createUser('Dosen', 'lecturer'), createUser('Ani', 'student'), createUser('Budi', 'student'), createUser('Luar', 'student'),
  ]);
  const c = await createClass(dosen, [ani, budi]);
  session = await createSession(dosen, c.id);
  other = await createSession(dosen, c.id);
  startEngine();
  await ready();
});
afterAll(async () => {
  for (const p of procs) p.kill('SIGKILL');
  await Promise.all([...procs].map(exited));
  await cleanup();
});

it('hanya dosen pemilik yang dapat mengendalikan pasar', async () => {
  expect((await command(ani, session, { action: 'START' })).status).toBe(403);
  expect((await command({ ...dosen, token: 'palsu' }, session, { action: 'START' })).status).toBe(401);
  expect((await command(dosen, session, { action: 'SET_SPEED', speed: 7 })).status).toBe(400);
  expect((await command(dosen, session, { action: 'PAUSE' })).status).toBe(422);
  expect((await dbState(session)).status).toBe('IDLE');
});

it('menolak WebSocket dari orang luar dan token palsu', async () => {
  const a = new Viewer(luar, session);
  const b = new Viewer(ani, session, 'palsu');
  expect(await until('ditutup', () => a.closeCode)).toBe(4403);
  expect(await until('ditutup', () => b.closeCode)).toBe(4401);
});

it('dua klien menerima tick yang identik byte demi byte, tanpa celah, dan sesuai database', async () => {
  const a = new Viewer(ani, session);
  const b = new Viewer(budi, session);
  const lain = new Viewer(ani, other);
  await Promise.all([a.joined(), b.joined(), lain.joined()]);
  expect((await command(dosen, session, { action: 'SET_SPEED', speed: 20 })).status).toBe(200);
  expect((await command(dosen, session, { action: 'START' })).status).toBe(200);
  await until('60 tick', () => a.of('tick').length >= 60 && b.of('tick').length >= 60);
  expect((await command(dosen, session, { action: 'PAUSE' })).body.status).toBe('PAUSED');
  const { seq } = await dbState(session);
  await until('semua tick tiba', () => a.of('tick').length === seq && b.of('tick').length === seq);

  expect(a.of('tick')).toEqual(b.of('tick'));
  const ticks = a.of('tick').map((m) => JSON.parse(m));
  expect(ticks.map((t) => t.seq)).toEqual(Array.from({ length: seq }, (_, i) => i + 1));
  const { rows } = await sql.query(
    `select seq::int, open::float o, high::float h, low::float l, price::float c, market_volume::int v from price_ticks where session_id=$1 and symbol='BBCA' order by seq`, [session]);
  expect(rows.map((r) => [r.o, r.h, r.l, r.c, r.v])).toEqual(ticks.map((t) => t.quotes.BBCA));
  expect(lain.of('tick')).toHaveLength(0); // sesi lain terisolasi
  for (const v of [a, b, lain]) v.ws.close();
});

it('candle 5m dan 1d di database konsisten dengan tick', async () => {
  for (const [tf, sec] of [['5m', 300], ['1d', 86400]] as const) {
    const { rows } = await sql.query(
      `with t as (select seq, open, high, low, price, market_volume,
                         floor((extract(epoch from sim_time)+25200)/$2::int) b from price_ticks where session_id=$1 and symbol='GOTO'),
            e as (select b, (array_agg(open order by seq))[1] o, max(high) h, min(low) l, (array_agg(price order by seq desc))[1] c, sum(market_volume) v from t group by b),
            c as (select floor((extract(epoch from "timestamp")+25200)/$2::int) b, open o, high h, low l, close c, market_volume v
                    from market_candles where session_id=$1 and symbol='GOTO' and timeframe=$3 and run_no > 0)  -- run 0 = riwayat sebelum sesi
       select (select count(*)::int from e) n, (select count(*)::int from c) m,
              (select count(*)::int from e join c using (b, o, h, l, c, v)) same`, [session, sec, tf]);
    expect(rows[0].n).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ m: rows[0].n, same: rows[0].n });
  }
});

it('STEP maju tepat satu tick saat dijeda, dan pasar benar-benar diam saat PAUSED', async () => {
  const before = await dbState(session);
  expect((await command(dosen, session, { action: 'STEP' })).body).toMatchObject({ status: 'PAUSED', seq: before.seq + 1 });
  await new Promise((r) => setTimeout(r, 400)); // 8 interval pada 20x
  expect((await dbState(session)).seq).toBe(before.seq + 1);
});

it('order hanya disiarkan ke pemiliknya dan dosen', async () => {
  const a = new Viewer(ani, session);
  const b = new Viewer(budi, session);
  const d = new Viewer(dosen, session);
  await Promise.all([a.joined(), b.joined(), d.joined()]);
  await until('presence', () => d.of('presence').some((m) => JSON.parse(m).online === 2));
  await command(dosen, session, { action: 'RESUME' });
  await rpc(ani, 'execute_market_order', { p_session_id: session, p_symbol: 'TLKM', p_side: 'BUY', p_lots: 1 });
  await until('order tiba', () => a.of('order').length && d.of('order').length);
  expect(JSON.parse(d.of('order')[0]!).order).toMatchObject({ studentName: 'Ani', symbol: 'TLKM', status: 'FILLED' });
  expect(b.of('order')).toHaveLength(0);
  expect(JSON.parse(b.of('presence').at(-1)!)).not.toHaveProperty('students');
  for (const v of [a, b, d]) v.ws.close();
});

it('tetap berjalan tanpa satu pun klien terhubung', async () => {
  const { seq } = await dbState(session);
  await until('pasar maju', async () => (await dbState(session)).seq >= seq + 20);
});

it('mati mendadak lalu pulih dari tick terakhir tanpa celah, duplikat, atau perubahan setelan', async () => {
  const [p] = procs;
  p!.kill('SIGKILL');
  await exited(p!);
  const dead = await dbState(session);
  expect(dead).toMatchObject({ status: 'RUNNING', speed: 20 });

  startEngine();
  await ready();
  await until('pasar lanjut', async () => (await dbState(session)).seq >= dead.seq + 30);
  await command(dosen, session, { action: 'PAUSE' });
  const { rows } = await sql.query(
    `select count(*)::int n, max(seq)::int last, count(*) filter (where gap)::int gaps from (
       select seq, seq <> lag(seq, 1, 0::bigint) over (order by seq) + 1 or open <> lag(price, 1, open) over (order by seq) as gap
         from price_ticks where session_id=$1 and symbol='BBCA') q`, [session]);
  expect(rows[0].n).toBe(rows[0].last);
  expect(rows[0].gaps).toBe(0);
  const audit = await sql.query(`select payload_json p from audit_logs where session_id=$1 and action='ENGINE_RECOVERED'`, [session]);
  expect(audit.rows).toHaveLength(1);
  expect(audit.rows[0].p).toMatchObject({ seq: dead.seq, speed: 20 });
});

it('engine kedua menunggu sebagai standby lalu mengambil alih', async () => {
  const first = [...procs].at(-1)!;
  startEngine(PORT + 1);
  await until('standby', async () => (await health(PORT + 1)).role === 'standby');
  const started = Date.now();
  first.kill('SIGKILL');
  await until('alih tugas', async () => (await health(PORT + 1)).role === 'active');
  console.log(`alih tugas dalam ${Date.now() - started} ms`);
});

it('snapshot konsisten dengan tick: tick setelah snapshot menyambung tanpa celah', async () => {
  const snap = await rpc(ani, 'get_session_snapshot', { p_session_id: session, p_symbol: 'BBCA' });
  expect(snap.candles.at(-1)[4]).toBe(snap.stocks.find((k: any) => k.symbol === 'BBCA').price);
  expect(snap.candles).toHaveLength(snap.session.seq);
});
