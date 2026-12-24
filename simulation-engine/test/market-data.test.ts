import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, control, createClass, createSession, createUser, rpc, sql, tickWith, type User } from './helpers.js';

let dosen: User, ani: User, luar: User;
let classId: string;

beforeAll(async () => {
  [dosen, ani, luar] = await Promise.all([createUser('Dosen', 'lecturer'), createUser('Ani', 'student'), createUser('Luar', 'student')]);
  classId = (await createClass(dosen, [ani])).id;
});
afterAll(cleanup);

const candles = (u: User, s: string, symbol: string, timeframe: string) =>
  rpc<[number, number, number, number, number, number][]>(u, 'get_candles', { p_session_id: s, p_symbol: symbol, p_timeframe: timeframe, p_limit: 5000 });
const wibDay = (epoch: number) => new Date((epoch + 25_200) * 1000).getUTCDay();

describe('riwayat sebelum sesi', () => {
  it('140 hari bursa, berakhir di harga awal, sebelum waktu mulai, dan OHLC valid', async () => {
    const s = await createSession(dosen, classId, ['BBCA', 'GOTO', 'WIKA']);
    const { rows: [info] } = await sql.query('select extract(epoch from sim_start_time)::bigint t from simulation_sessions where id = $1', [s]);
    for (const symbol of ['BBCA', 'GOTO', 'WIKA']) {
      const daily = await candles(ani, s, symbol, '1d');
      expect(daily).toHaveLength(140);
      const { rows: [k] } = await sql.query('select initial_price::float p from session_stocks where session_id = $1 and symbol = $2', [s, symbol]);
      expect(daily.at(-1)![4]).toBe(k.p);
      for (const [t, o, h, l, c] of daily) {
        expect(t).toBeLessThan(Number(info.t));
        expect(l <= Math.min(o, c) && h >= Math.max(o, c) && l >= 50).toBe(true);
        expect([1, 2, 3, 4, 5]).toContain(wibDay(t));
      }
    }
    // Jam per hari: Senin-Kamis 6 candle (13.30-14.00 masuk candle 13.00), Jumat 5.
    const hourly = await candles(ani, s, 'BBCA', '1h');
    const perDay = new Map<number, number>();
    for (const [t] of hourly) perDay.set(Math.floor((t + 25_200) / 86_400), (perDay.get(Math.floor((t + 25_200) / 86_400)) ?? 0) + 1);
    for (const [day, n] of perDay) expect(n).toBe(wibDay(day * 86_400 - 25_200) === 5 ? 5 : 6);
    expect(await candles(ani, s, 'BBCA', '1m')).toEqual([]);
  });

  it('candle sesi menyambung riwayat, dan RESET tidak menghapus riwayat', async () => {
    const s = await createSession(dosen, classId, ['BBCA']);
    const hourlyBefore = (await candles(ani, s, 'BBCA', '1h')).length;
    await control(s, dosen, 'START');
    await tickWith(s, { BBCA: [8500, 8550, 8500, 8525] });
    const daily = await candles(ani, s, 'BBCA', '1d');
    expect(daily).toHaveLength(141);
    expect(daily.at(-1)!.slice(1, 5)).toEqual([8500, 8550, 8500, 8525]);
    expect(await candles(ani, s, 'BBCA', '1h')).toHaveLength(hourlyBefore + 1);
    await control(s, dosen, 'RESET', null, true);
    expect(await candles(ani, s, 'BBCA', '1d')).toHaveLength(140);
    expect(await candles(ani, s, 'BBCA', '1h')).toHaveLength(hourlyBefore);
  });

  it('35 saham dibuat cepat, dan candle 1h punya sumbu high/low seperti candle sesi', async () => {
    const { rows: [all] } = await sql.query<{ s: string[] }>('select array_agg(symbol order by symbol) s from stocks');
    const started = Date.now();
    const s = await createSession(dosen, classId, all!.s);
    // Riwayat dibuat di dalam permintaan pembuatan sesi; batas waktu Supabase untuk klien 8 detik.
    expect(Date.now() - started).toBeLessThan(3000);
    const { rows: [r] } = await sql.query(
      `select count(*)::int n,
              count(*) filter (where high = greatest(open, close) and low = least(open, close))::int flat,
              count(*) filter (where low > least(open, close) or high < greatest(open, close))::int invalid
         from market_candles where session_id = $1 and run_no = 0 and timeframe = '1h'`, [s]);
    expect(r.n).toBeGreaterThan(35 * 800);
    expect(r.invalid).toBe(0);
    // Dengan 4 titik per jam dulu sekitar 60% tanpa sumbu; candle sesi dari engine sekitar 20%.
    expect(r.flat / r.n).toBeLessThan(0.3);
  });

  it('orang luar tidak bisa membaca riwayat sesi', async () => {
    const s = await createSession(dosen, classId, ['BBCA']);
    await expect(candles(luar, s, 'BBCA', '1d')).rejects.toThrow(/akses/);
  });
});

describe('indeks simulasi', () => {
  it('bernilai 1.000 pada harga awal dan mengikuti rata-rata perubahan harga', async () => {
    const s = await createSession(dosen, classId, ['BBCA', 'TLKM']);
    const before = await rpc<[number, number][]>(ani, 'get_index_series', { p_session_id: s, p_timeframe: '1d' });
    expect(before).toHaveLength(140);
    expect(before.at(-1)![1]).toBe(1000);
    await control(s, dosen, 'START');
    await tickWith(s, { BBCA: [8500, 9350, 8500, 9350], TLKM: [2900, 2900, 2900, 2900] }); // +10% dan 0%
    const after = await rpc<[number, number][]>(ani, 'get_index_series', { p_session_id: s, p_timeframe: '1d' });
    expect(after.at(-1)![1]).toBe(1050);
    await expect(rpc(ani, 'get_index_series', { p_session_id: s, p_timeframe: '1m' })).rejects.toThrow(/1h atau 1d/);
    await expect(rpc(luar, 'get_index_series', { p_session_id: s })).rejects.toThrow(/akses/);
  });

  it('snapshot memuat kategori dan harga awal', async () => {
    const s = await createSession(dosen, classId, ['BBCA', 'WIKA']);
    const snap = await rpc(ani, 'get_session_snapshot', { p_session_id: s });
    expect(snap.stocks).toEqual([
      expect.objectContaining({ symbol: 'BBCA', category: 'LQ45', initial: 8500 }),
      expect.objectContaining({ symbol: 'WIKA', category: 'Pemantauan Khusus', initial: 204 }),
    ]);
  });
});

describe('daftar saham dan watchlist', () => {
  it('35 saham, semuanya berkategori dan berharga minimal Rp50', async () => {
    const { data } = await ani.db.from('stocks').select('symbol, category, base_price');
    expect(data).toHaveLength(35);
    expect(data!.every((s) => s.category && Number(s.base_price) >= 50)).toBe(true);
  });

  it('watchlist hanya milik sendiri dan hanya lewat RPC', async () => {
    await rpc(ani, 'set_watch', { p_symbol: 'bbca', p_watch: true });
    await rpc(ani, 'set_watch', { p_symbol: 'WIKA', p_watch: true });
    await rpc(ani, 'set_watch', { p_symbol: 'WIKA', p_watch: false });
    const mine = await ani.db.from('watchlist').select('symbol');
    expect(mine.data).toEqual([{ symbol: 'BBCA' }]);
    expect((await luar.db.from('watchlist').select('symbol')).data).toEqual([]);
    expect((await luar.db.from('watchlist').insert({ user_id: luar.id, symbol: 'BBCA' })).error).not.toBeNull();
    await expect(rpc(ani, 'set_watch', { p_symbol: 'XXXX', p_watch: true })).rejects.toThrow();
  });
});
