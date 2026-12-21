import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvariants, cleanup, control, createClass, createSession, createUser, rpc, sql, tickWith, type User } from './helpers.js';

let dosen: User, dosenLain: User, ani: User, budi: User, luar: User;
let classId: string;
const sessions: string[] = [];

beforeAll(async () => {
  [dosen, dosenLain, ani, budi, luar] = await Promise.all([
    createUser('Dosen', 'lecturer'), createUser('DosenLain', 'lecturer'),
    createUser('Ani', 'student'), createUser('Budi', 'student'), createUser('Luar', 'student'),
  ]);
  classId = (await createClass(dosen, [ani, budi])).id;
});
afterAll(cleanup);

async function running(): Promise<string> {
  const s = await createSession(dosen, classId);
  sessions.push(s);
  await control(s, dosen, 'START');
  return s;
}
const market = (u: User, s: string, side: string, lots: number, symbol = 'BBCA', id: string | null = null) =>
  rpc(u, 'execute_market_order', { p_session_id: s, p_symbol: symbol, p_side: side, p_lots: lots, p_client_order_id: id });
const cond = (u: User, s: string, side: string, type: string, lots: number, price: number, symbol = 'BBCA') =>
  rpc(u, 'place_conditional_order', { p_session_id: s, p_symbol: symbol, p_side: side, p_type: type, p_lots: lots, p_price_target: price });
const me = async (u: User, s: string) => (await rpc(u, 'get_session_snapshot', { p_session_id: s })).me;
const order = async (u: User, s: string, id: string) => (await me(u, s)).orders.find((o: any) => o.id === id);

describe('order MARKET', () => {
  it('menghitung saldo, biaya 0,15% / 0,25%, dan PnL dengan tepat', async () => {
    const s = await running();
    const buy = await market(ani, s, 'BUY', 10);
    expect(buy).toMatchObject({ status: 'FILLED', executedPrice: 8500, fee: 12_750, filledLots: 10 });
    expect(await me(ani, s)).toMatchObject({ cash: 100_000_000 - 8_500_000 - 12_750, holdings: [{ symbol: 'BBCA', lots: 10, avgPrice: 8512.75 }] });

    await tickWith(s, { BBCA: [8500, 9000, 8500, 9000] });
    const sell = await market(ani, s, 'SELL', 4);
    expect(sell).toMatchObject({ status: 'FILLED', executedPrice: 9000, fee: 9_000, realizedPnl: 3_600_000 - 9_000 - 3_405_100 });
    await checkInvariants(s);
  });

  it('menolak saldo kurang, lot kurang, dan pasar yang dijeda', async () => {
    const s = await running();
    expect(await market(ani, s, 'BUY', 118)).toMatchObject({ status: 'REJECTED', reason: 'Saldo tidak mencukupi' });
    expect(await market(ani, s, 'BUY', 117)).toMatchObject({ status: 'FILLED' });
    expect(await market(ani, s, 'SELL', 118)).toMatchObject({ status: 'REJECTED', reason: 'Lot yang tersedia tidak mencukupi' });
    await control(s, dosen, 'PAUSE');
    expect(await market(ani, s, 'SELL', 1)).toMatchObject({ status: 'REJECTED', reason: 'Pasar sedang tidak berjalan' });
    await expect(market(ani, s, 'BUY', 0)).rejects.toThrow(/lot/i);
    await expect(market(ani, s, 'BUY', -5)).rejects.toThrow(/lot/i);
  });

  it('menolak perdagangan pada harga beku saat engine mati', async () => {
    const s = await running();
    await sql.query(`update simulation_sessions set status_changed_at = now() - interval '1 minute' where id=$1`, [s]);
    expect(await market(ani, s, 'BUY', 1)).toMatchObject({ status: 'REJECTED', reason: expect.stringContaining('terputus') });
  });

  it('tidak pernah mengubah harga atau volume pasar', async () => {
    const s = await running();
    const read = () => sql.query('select symbol, current_price, current_volume from session_stocks where session_id=$1 order by 1', [s]);
    const before = (await read()).rows;
    await market(ani, s, 'BUY', 100);
    await market(ani, s, 'SELL', 100);
    expect((await read()).rows).toEqual(before);
    await tickWith(s, {});
    expect((await sql.query(`select market_volume::int v from price_ticks where session_id=$1 and symbol='BBCA'`, [s])).rows).toEqual([{ v: 1000 }]);
  });
});

describe('konkurensi', () => {
  it('60 order beli serentak: tidak ada saldo negatif atau belanja ganda', async () => {
    const s = await running();
    // Satu order = 20 lot = Rp17.025.500, jadi saldo hanya cukup untuk 5.
    const r = await Promise.all(Array.from({ length: 60 }, () => market(ani, s, 'BUY', 20)));
    expect(r.filter((o) => o.status === 'FILLED')).toHaveLength(5);
    expect(await me(ani, s)).toMatchObject({ cash: 100_000_000 - 5 * 17_025_500, holdings: [{ lots: 100 }] });
    await checkInvariants(s);
  });

  it('40 order jual serentak: tidak ada lot negatif', async () => {
    const s = await running();
    await market(budi, s, 'BUY', 10);
    const r = await Promise.all(Array.from({ length: 40 }, () => market(budi, s, 'SELL', 3)));
    expect(r.filter((o) => o.status === 'FILLED')).toHaveLength(3);
    expect((await me(budi, s)).holdings[0].lots).toBe(1);
    await checkInvariants(s);
  });

  it('pengiriman ulang dengan client_order_id sama hanya dieksekusi sekali', async () => {
    const s = await running();
    const id = randomUUID();
    const r = await Promise.all(Array.from({ length: 10 }, () => market(ani, s, 'BUY', 1, 'BBCA', id)));
    expect(new Set(r.map((o) => o.id)).size).toBe(1);
    expect((await me(ani, s)).holdings[0].lots).toBe(1);
  });

  it('order, pembatalan, dan tick yang berebut tidak deadlock dan tetap seimbang', async () => {
    const s = await running();
    await Promise.all([market(ani, s, 'BUY', 20), market(budi, s, 'BUY', 20)]);
    let busy = true;
    const ticker = (async () => {
      for (let i = 0; busy; i++) await tickWith(s, { BBCA: [8500, 8550, 8450, i % 2 ? 8525 : 8475] });
    })();
    const trader = async (u: User, seed: number) => {
      for (let i = 0; i < 25; i++) {
        const k = (seed + i) % 5;
        if (k === 0) await market(u, s, 'BUY', 2);
        if (k === 1) await market(u, s, 'SELL', 2);
        if (k === 2) await cond(u, s, 'BUY', 'LIMIT', 3, 8450);
        if (k === 3) await cond(u, s, 'SELL', 'STOP_LOSS', 2, 8400);
        if (k === 4) {
          const o = await cond(u, s, 'BUY', 'LIMIT', 1, 8000);
          if (o.status === 'PENDING') await rpc(u, 'cancel_order', { p_order_id: o.id });
        }
      }
    };
    await Promise.all([ani, budi].flatMap((u) => [0, 1, 2, 3].map((n) => trader(u, n))));
    busy = false;
    await ticker;
    await checkInvariants(s);
  });
});

describe('LIMIT, STOP_LOSS, TAKE_PROFIT', () => {
  it('LIMIT BUY menahan saldo dan tereksekusi saat harga menyentuh', async () => {
    const s = await running();
    const o = await cond(ani, s, 'BUY', 'LIMIT', 10, 8400);
    expect(o.status).toBe('PENDING');
    expect((await me(ani, s)).reservedCash).toBe(8_412_600);
    expect(await market(ani, s, 'BUY', 110)).toMatchObject({ status: 'REJECTED' }); // saldo tertahan tak bisa dipakai lagi
    await tickWith(s, { BBCA: [8500, 8500, 8425, 8450] });
    expect((await order(ani, s, o.id)).status).toBe('PENDING');
    await tickWith(s, { BBCA: [8450, 8450, 8375, 8425] });
    expect(await order(ani, s, o.id)).toMatchObject({ status: 'FILLED', executedPrice: 8400 });
    expect((await me(ani, s)).reservedCash).toBe(0);
    await checkInvariants(s);
  });

  it('gap menguntungkan LIMIT BUY dan merugikan STOP_LOSS', async () => {
    const s = await running();
    await market(ani, s, 'BUY', 10);
    const limit = await cond(ani, s, 'BUY', 'LIMIT', 5, 8400);
    const sl = await cond(ani, s, 'SELL', 'STOP_LOSS', 10, 8300);
    await tickWith(s, { BBCA: [8200, 8250, 8150, 8200] });
    expect(await order(ani, s, limit.id)).toMatchObject({ status: 'FILLED', executedPrice: 8200 });
    expect(await order(ani, s, sl.id)).toMatchObject({ status: 'FILLED', executedPrice: 8200 });
    await checkInvariants(s);
  });

  it('TAKE_PROFIT menutup posisi dan membatalkan STOP_LOSS pasangannya', async () => {
    const s = await running();
    await market(ani, s, 'BUY', 10);
    const sl = await cond(ani, s, 'SELL', 'STOP_LOSS', 10, 8000);
    const tp = await cond(ani, s, 'SELL', 'TAKE_PROFIT', 10, 9000);
    await tickWith(s, { BBCA: [8500, 9025, 8500, 9000] });
    expect(await order(ani, s, tp.id)).toMatchObject({ status: 'FILLED', executedPrice: 9000 });
    expect((await order(ani, s, sl.id)).status).toBe('CANCELLED');
    await market(ani, s, 'BUY', 5);
    await tickWith(s, { BBCA: [9000, 9000, 7900, 7900] });
    expect((await me(ani, s)).holdings[0].lots).toBe(5); // SL lama tidak menyentuh posisi baru
    await checkInvariants(s);
  });

  it('memvalidasi fraksi harga dan arah SL/TP', async () => {
    const s = await running();
    await market(ani, s, 'BUY', 1);
    await expect(cond(ani, s, 'BUY', 'LIMIT', 1, 8410)).rejects.toThrow(/fraksi/);
    await expect(cond(ani, s, 'BUY', 'STOP_LOSS', 1, 8400)).rejects.toThrow(/menjual/);
    expect(await cond(ani, s, 'SELL', 'STOP_LOSS', 1, 8600)).toMatchObject({ status: 'REJECTED' });
    expect(await cond(ani, s, 'SELL', 'TAKE_PROFIT', 1, 8400)).toMatchObject({ status: 'REJECTED' });
  });

  it('pembatalan mengembalikan lot dan saldo yang ditahan', async () => {
    const s = await running();
    await market(ani, s, 'BUY', 10);
    const o = await cond(ani, s, 'SELL', 'LIMIT', 10, 9000);
    expect(await market(ani, s, 'SELL', 1)).toMatchObject({ status: 'REJECTED' });
    await expect(rpc(budi, 'cancel_order', { p_order_id: o.id })).rejects.toThrow(/tidak ditemukan/);
    await rpc(ani, 'cancel_order', { p_order_id: o.id });
    expect(await market(ani, s, 'SELL', 10)).toMatchObject({ status: 'FILLED' });
    await checkInvariants(s);
  });
});

describe('kontrol, reset, dan audit', () => {
  it('menolak transisi yang tidak sah, mahasiswa, dan dosen kelas lain', async () => {
    const s = await createSession(dosen, classId);
    await expect(control(s, dosen, 'PAUSE')).rejects.toThrow(/tidak dapat dilakukan/);
    await expect(control(s, ani, 'START')).rejects.toThrow(/dosen pemilik/);
    await expect(control(s, dosenLain, 'START')).rejects.toThrow(/dosen pemilik/);
    await expect(control(s, dosen, 'SET_SPEED', 3)).rejects.toThrow(/Kecepatan/);
  });

  it('commit tick menolak nomor urut yang tidak berurutan', async () => {
    const s = await running();
    await expect(sql.query(`select engine.commit_tick($1,1,5,now(),now(),'[]','{}')`, [s])).rejects.toMatchObject({ code: 'SM409' });
  });

  for (const clear of [false, true]) {
    it(`RESET mengembalikan kondisi awal (${clear ? 'riwayat dihapus' : 'riwayat disimpan'})`, async () => {
      const s = await running();
      await market(ani, s, 'BUY', 10);
      await cond(ani, s, 'BUY', 'LIMIT', 5, 8000);
      await tickWith(s, { BBCA: [8500, 8700, 8500, 8700] });
      const seed = async () => (await sql.query('select rng_seed from engine.session_state where session_id=$1', [s])).rows[0].rng_seed;
      const before = await seed();
      await control(s, dosen, 'RESET', null, clear);
      const snap = await rpc(ani, 'get_session_snapshot', { p_session_id: s });
      expect(snap.session).toMatchObject({ status: 'IDLE', runNo: 2, seq: 0, simTime: snap.session.simStart });
      expect(snap.me).toMatchObject({ cash: 100_000_000, reservedCash: 0, realizedPnl: 0, holdings: [], orders: [] });
      expect(snap.stocks.find((k: any) => k.symbol === 'BBCA').price).toBe(8500);
      expect(snap.candles).toEqual([]);
      expect(await seed()).not.toBe(before);
      const old = await rpc(ani, 'get_candles', { p_session_id: s, p_symbol: 'BBCA', p_run_no: 1 });
      expect(old).toHaveLength(clear ? 0 : 1);
      const log = await dosen.db.from('audit_logs').select('action, actor_name').eq('session_id', s).order('id');
      expect(log.data!.map((a) => a.action)).toEqual(['SESSION_CREATED', 'START', 'RESET']);
      expect(log.data![2]!.actor_name).toBe('Dosen');
    });
  }

  it('audit_logs tidak dapat diubah atau dihapus, bahkan oleh pemilik database', async () => {
    await expect(sql.query('update audit_logs set action = $1', ['x'])).rejects.toThrow(/append-only/);
    await expect(sql.query('delete from audit_logs')).rejects.toThrow(/append-only/);
  });
});

describe('keamanan (RLS & hak akses)', () => {
  it('peran di metadata pendaftaran diabaikan', async () => {
    const { data } = await ani.db.from('profiles').select('role').eq('id', ani.id).single();
    expect(data!.role).toBe('student');
    await expect(rpc(ani, 'create_class', { p_name: 'Retas' })).rejects.toThrow(/Hanya dosen/);
  });

  it('klien tidak dapat menulis langsung ke tabel mana pun', async () => {
    const s = await running();
    const attempts = await Promise.all([
      ani.db.from('portfolios').update({ cash_balance: 9e12 }).eq('session_id', s),
      ani.db.from('session_stocks').update({ current_price: 1 }).eq('session_id', s),
      ani.db.from('profiles').update({ role: 'lecturer' }).eq('id', ani.id),
      ani.db.from('orders').insert({ session_id: s }),
      ani.db.from('lecturer_allowlist').insert({ email: 'x@y.z' }),
      ani.db.from('lecturer_allowlist').select('*'),
      dosen.db.from('simulation_sessions').update({ status: 'ENDED' }).eq('id', s),
      dosen.db.from('audit_logs').delete().eq('session_id', s),
      ani.db.schema('engine' as any).from('session_state').select('*'),
      ani.db.schema('engine' as any).rpc('control', { p_session: s, p_actor: dosen.id, p_action: 'PAUSE' }),
      ani.db.schema('private' as any).rpc('place_order', {}),
    ]);
    attempts.forEach((r, i) => expect(r.error, `percobaan ${i}`).not.toBeNull());
  });

  it('mahasiswa tidak melihat data mahasiswa lain, dan orang luar tidak melihat apa pun', async () => {
    const s = await running();
    await market(budi, s, 'BUY', 1);
    const count = async (u: User, table: string) => (await u.db.from(table).select('*').eq('session_id', s)).data!.length;
    expect(await count(ani, 'orders')).toBe(0);
    expect(await count(ani, 'portfolios')).toBe(1);
    expect(await count(ani, 'audit_logs')).toBe(0);
    expect(await count(dosen, 'orders')).toBe(1);
    expect(await count(dosen, 'portfolios')).toBe(2);
    for (const u of [luar, dosenLain]) {
      for (const t of ['orders', 'portfolios', 'session_stocks', 'market_candles', 'audit_logs']) expect(await count(u, t)).toBe(0);
      await expect(rpc(u, 'get_session_snapshot', { p_session_id: s })).rejects.toThrow(/akses/);
      await expect(market(u, s, 'BUY', 1)).rejects.toThrow(/bukan peserta/);
    }
    await expect(rpc(ani, 'get_leaderboard', { p_session_id: s })).rejects.toThrow(/Hanya dosen/);
    await expect(rpc(ani, 'get_trade_feed', { p_session_id: s })).rejects.toThrow(/Hanya dosen/);
  });

  it('setiap sesi punya portofolio sendiri, juga untuk mahasiswa yang bergabung belakangan', async () => {
    const a = await running();
    const b = await running();
    await market(ani, a, 'BUY', 10);
    expect((await me(ani, b)).cash).toBe(100_000_000);
    const telat = await createUser('Telat', 'student');
    const { data } = await dosen.db.from('classes').select('join_code').eq('id', classId).single();
    await rpc(telat, 'join_class', { p_code: ` ${data!.join_code.toLowerCase()} ` });
    expect((await me(telat, a)).cash).toBe(100_000_000);
  });

  it('mahasiswa yang bergabung saat sesi ENDED mendapat portofolio setelah RESET', async () => {
    const kelas = await createClass(dosen, []);
    const s = await createSession(dosen, kelas.id);
    sessions.push(s);
    await control(s, dosen, 'END');
    const akhir = await createUser('Akhir', 'student');
    await rpc(akhir, 'join_class', { p_code: kelas.join_code });
    expect(await me(akhir, s)).toBeNull();
    await control(s, dosen, 'RESET');
    await control(s, dosen, 'START');
    expect(await me(akhir, s)).toMatchObject({ cash: 100_000_000 });
    expect(await market(akhir, s, 'BUY', 1)).toMatchObject({ status: 'FILLED' });
  });

  it('leaderboard menghitung ekuitas dan peringkat', async () => {
    const s = await running();
    await market(ani, s, 'BUY', 100);
    await tickWith(s, { BBCA: [8500, 9000, 8500, 9000] });
    const board = await rpc(dosen, 'get_leaderboard', { p_session_id: s });
    expect(board[0]).toMatchObject({ rank: 1, name: 'Ani', equity: 100_000_000 + 5_000_000 - 127_500, unrealizedPnl: 4_872_500, returnPct: 4.8725 });
  });
});
