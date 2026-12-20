import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { inject } from 'vitest';

export const local = inject('local');
export const sql = new pg.Pool({ connectionString: local.dbUrl, max: 20 });
const auth = { autoRefreshToken: false, persistSession: false };
const admin = createClient(local.apiUrl, local.secretKey, { auth });
const TAG = `t${randomUUID().slice(0, 8)}`;

export interface User {
  id: string;
  name: string;
  db: SupabaseClient;
  token: string;
}

export async function createUser(name: string, role: 'lecturer' | 'student'): Promise<User> {
  const email = `${TAG}.${name}@simsaham.test`.toLowerCase();
  if (role === 'lecturer') await sql.query('insert into lecturer_allowlist (email) values ($1) on conflict do nothing', [email]);
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: 'rahasia-uji-123',
    email_confirm: true,
    user_metadata: { full_name: name, role: 'lecturer' }, // "role" di sini harus diabaikan
  });
  if (error) throw error;
  const db = createClient(local.apiUrl, local.publishableKey, { auth });
  const login = await db.auth.signInWithPassword({ email, password: 'rahasia-uji-123' });
  if (login.error) throw login.error;
  return { id: data.user.id, name, db, token: login.data.session.access_token };
}

export async function rpc<T = any>(u: User, fn: string, args: object): Promise<T> {
  const { data, error } = await u.db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function createClass(lecturer: User, students: User[]): Promise<{ id: string; join_code: string }> {
  const c = await rpc(lecturer, 'create_class', { p_name: `Kelas ${TAG}` });
  for (const s of students) await rpc(s, 'join_class', { p_code: c.join_code });
  return c;
}

export const createSession = (lecturer: User, classId: string, symbols = ['BBCA', 'GOTO', 'TLKM'], days = 5) =>
  rpc<string>(lecturer, 'create_session', {
    p_class_id: classId,
    p_name: `Sesi ${TAG}`,
    p_symbols: symbols,
    p_start_date: '2027-01-04', // Senin
    p_trading_days: days,
  });

export const control = (session: string, actor: User, action: string, speed: number | null = null, clear = false) =>
  sql.query('select engine.control($1,$2,$3,$4,$5)', [session, actor.id, action, speed, clear]);

/** Commit tick dengan harga yang ditentukan uji: { BBCA: [o, h, l, c] }. */
export async function tickWith(session: string, quotes: Record<string, [number, number, number, number]>) {
  const { rows } = await sql.query('select run_no, last_seq, current_sim_time t from simulation_sessions where id=$1', [session]);
  const { rows: stocks } = await sql.query('select symbol, current_price::float p from session_stocks where session_id=$1', [session]);
  const ticks = stocks.map(({ symbol, p }) => {
    const [o, h, l, c] = quotes[symbol] ?? [p, p, p, p];
    return { s: symbol, o, h, l, c, v: 1000 };
  });
  const t: Date = rows[0].t;
  await sql.query('select engine.commit_tick($1,$2,$3,$4,$5,$6,$7)', [
    session, rows[0].run_no, Number(rows[0].last_seq) + 1, t, new Date(t.getTime() + 60_000), JSON.stringify(ticks), '{}',
  ]);
}

export async function cleanup(): Promise<void> {
  const c = await sql.connect();
  try {
    await c.query('begin');
    await c.query('alter table audit_logs disable trigger audit_logs_append_only');
    const mine = `(select s.id from simulation_sessions s join classes k on k.id=s.class_id where k.name like '%${TAG}')`;
    await c.query(`delete from audit_logs where session_id in ${mine}`);
    await c.query(`delete from simulation_sessions where id in ${mine}`);
    await c.query(`delete from classes where name like '%${TAG}'`);
    await c.query('alter table audit_logs enable trigger audit_logs_append_only');
    await c.query(`delete from auth.users where email like '${TAG}.%'`);
    await c.query(`delete from lecturer_allowlist where email like '${TAG}.%'`);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
    await sql.end();
  }
}

/** Invarian yang harus selalu berlaku untuk setiap portofolio di sesi. */
export async function checkInvariants(session: string) {
  const { rows } = await sql.query(
    `select p.id, p.cash_balance::float cash, p.reserved_cash::float reserved, p.realized_pnl::float realized,
            coalesce((select sum(h.lot_quantity*100*k.current_price) from holdings h join session_stocks k on k.session_id=p.session_id and k.symbol=h.symbol where h.portfolio_id=p.id),0)::float stock,
            coalesce((select sum(total_cost) from holdings where portfolio_id=p.id),0)::float cost,
            coalesce((select sum(reserved_cash) from orders where portfolio_id=p.id and status='PENDING'),0)::float pending
       from portfolios p where p.session_id=$1`,
    [session],
  );
  for (const r of rows) {
    const drift = r.cash + r.stock - 100_000_000 - (r.realized + (r.stock - r.cost));
    if (Math.abs(drift) > 0.01) throw new Error(`ekuitas tidak seimbang: ${JSON.stringify({ ...r, drift })}`);
    if (Math.abs(r.reserved - r.pending) > 0.001) throw new Error(`saldo tertahan tidak cocok: ${JSON.stringify(r)}`);
  }
  return rows;
}
