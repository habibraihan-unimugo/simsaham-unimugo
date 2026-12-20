// Uji engine terhadap Supabase LOKAL, dengan runtime Cloudflare di komputer sendiri (wrangler dev).
// Memakai akun dan kelas sekali pakai yang dihapus di akhir; data lain tidak disentuh.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { localEngine, sleep, testClass } from "../scripts/testing.mjs";
import { connect, openClient, report, runBench } from "./bench.mjs";

mkdirSync(new URL("../web/out", import.meta.url), { recursive: true });
const engineUrl = "http://127.0.0.1:8787";
const engine = localEngine();
const t = await testClass();
const { db, local } = t;
const config = { engineUrl, supabaseUrl: local.apiUrl, publishableKey: local.publishableKey, password: t.password };

const saved = (id) => db.query("select status, last_seq::int seq, run_no, speed_multiplier speed from simulation_sessions where id=$1", [id]).then((r) => r.rows[0]);
const checkSeq = async (id, run = 1) => {
  const { rows } = await db.query("select symbol, count(*)::int n, max(seq)::int last from price_ticks where session_id=$1 and run_no=$2 group by 1", [id, run]);
  for (const r of rows) assert.equal(r.n, r.last, `tick hilang atau ganda: ${JSON.stringify(r)}`);
  return rows[0]?.last ?? 0;
};
const step = (name) => console.log(`\n# ${name}`);
const until = async (what, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`tidak tercapai: ${what}`);
};

async function nimLogin(nim) {
  const res = await fetch(`${engineUrl}/auth/nim`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nim }) });
  const reply = await res.json();
  if (!res.ok) return { status: res.status, error: reply.error };
  const client = createClient(local.apiUrl, local.publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.auth.setSession(reply);
  if (error) throw error;
  return { status: 200, db: client, token: reply.access_token, id: data.user.id, email: data.user.email };
}
const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

try {
  const email = await t.createLecturer();
  const other = await t.createLecturer("lain");
  await engine.start();
  const dosen = await connect({ ...config, email });
  const luar = await connect({ ...config, email: other });

  step("Login NIM dan daftar mahasiswa");
  const s0 = await dosen.newSession();
  const classId = (await db.query("select class_id from simulation_sessions where id=$1", [s0])).rows[0].class_id;
  const [n1, n2] = [t.nim(1), t.nim(2)];
  assert.equal((await nimLogin(n1)).status, 404);
  assert.equal((await nimLogin("a b")).status, 400);
  const list = [{ nim: ` ${n1.toLowerCase()} `, name: "Siti Rahma" }, { nim: n2, name: "Budi Santoso" }];
  assert.ok((await luar.db.rpc("add_students", { p_class_id: classId, p_students: list })).error, "dosen lain tidak boleh mengubah daftar");
  assert.match((await dosen.db.rpc("add_students", { p_class_id: classId, p_students: [{ nim: "x", name: "Y" }] })).error.message, /NIM tidak valid/);
  assert.equal(ok(await dosen.db.rpc("add_students", { p_class_id: classId, p_students: list })), 2);
  const twice = await Promise.all([nimLogin(n1), nimLogin(n1)]); // klik ganda saat akun belum ada
  assert.ok(twice.some((r) => r.status === 200));
  const siti = await nimLogin(n1.toLowerCase());
  const budi = await nimLogin(n2);
  assert.deepEqual([siti.status, budi.status], [200, 200]);
  assert.deepEqual(ok(await siti.db.from("profiles").select("full_name, role")), [{ full_name: "Siti Rahma", role: "student" }]);
  assert.equal(ok(await siti.db.from("classes").select("id")).length, 1);
  assert.equal(ok(await siti.db.from("portfolios").select("id")).length, 1, "portofolio sesi yang sudah ada");
  assert.deepEqual(ok(await siti.db.from("class_roster").select("nim")), [], "daftar NIM tidak terbaca mahasiswa");
  assert.ok((await siti.db.rpc("add_students", { p_class_id: classId, p_students: list })).error);
  assert.ok((await siti.db.rpc("engine_nim_lookup", { p_nim: n2 })).error);
  // Seperti setelah secret key diganti: kata sandi internal lama tidak berlaku lagi.
  ok(await t.admin.auth.admin.updateUserById(siti.id, { password: randomUUID() }));
  assert.equal((await nimLogin(n1)).id, siti.id);
  console.log("NIM terdaftar bisa masuk, yang lain ditolak, daftar tertutup bagi mahasiswa dan dosen lain");

  step("Notifikasi order");
  const board = openClient(engineUrl, s0, dosen.token);
  const a = openClient(engineUrl, s0, siti.token);
  const b = openClient(engineUrl, s0, budi.token);
  await Promise.all([board.ready, a.ready, b.ready]);
  await dosen.control(s0, "SET_SPEED", { speed: 20 });
  await dosen.control(s0, "START");
  await until("tick pertama", () => a.ticks.length > 0);
  const buy = ok(await siti.db.rpc("execute_market_order", { p_session_id: s0, p_symbol: "BBCA", p_side: "BUY", p_lots: 5 }));
  assert.equal(buy.status, "FILLED");
  const seen = await until("order beli sampai ke dosen", () => board.orders.find((o) => o.id === buy.id));
  assert.deepEqual([seen.studentName, seen.status, seen.studentId], ["Siti Rahma", "FILLED", siti.id]);
  for (const [type, step] of [["STOP_LOSS", -25], ["TAKE_PROFIT", 25]]) {
    ok(await siti.db.rpc("place_conditional_order", { p_session_id: s0, p_symbol: "BBCA", p_side: "SELL", p_type: type, p_lots: 5, p_price_target: Math.round(buy.executedPrice / 25) * 25 + step * 2 }));
  }
  const sold = await until("stop loss atau take profit tereksekusi", () => a.orders.find((o) => o.side === "SELL" && o.status === "FILLED"), 60_000);
  const cancelled = await until("pasangannya dibatalkan", () => a.orders.find((o) => o.side === "SELL" && o.status === "CANCELLED"));
  await until("keduanya sampai ke dosen", () => [sold, cancelled].every((x) => board.orders.some((o) => o.id === x.id && o.status === x.status)));
  assert.equal(b.orders.length, 0, "mahasiswa lain tidak boleh menerima order ini");
  await dosen.control(s0, "END");
  assert.equal((await db.query("select count(*)::int n from engine.order_events where session_id=$1", [s0])).rows[0].n, 0);
  for (const c of [board, a, b]) c.ws.close();
  ok(await dosen.db.rpc("remove_student", { p_class_id: classId, p_nim: n2 }));
  assert.equal((await nimLogin(n2)).status, 404);
  assert.equal(ok(await budi.db.from("classes").select("id")).length, 0);
  console.log("order sampai ke pemiliknya dan dosen saja; mahasiswa yang dikeluarkan kehilangan akses");

  step("Hak akses");
  const s1 = await dosen.newSession();
  for (const [fn, args] of [["engine_load_session", { p_session: s1 }], ["engine_control", { p_session: s1, p_actor: randomUUID(), p_action: "START" }]]) {
    const { error } = await dosen.db.rpc(fn, args);
    assert.ok(error, `${fn} seharusnya tertutup bagi pengguna aplikasi`);
  }
  await assert.rejects(luar.control(s1, "START"), { status: 403 });
  const stranger = openClient(engineUrl, s1, luar.token);
  await assert.rejects(stranger.ready);
  assert.equal(stranger.closed, 4403);
  const crossed = openClient(engineUrl, s1, "bukan-token");
  await assert.rejects(crossed.ready);
  assert.equal(crossed.closed, 4401);
  const blocked = await fetch(`${engineUrl}/ws?session=${s1}`, { headers: { Origin: "https://situs-lain.test" } });
  assert.equal(blocked.status, 403);
  console.log("fungsi engine tertutup, orang luar ditolak, token palsu ditolak");

  step("Kontrol pasar");
  const c1 = openClient(engineUrl, s1, dosen.token);
  await c1.ready;
  await assert.rejects(dosen.control(s1, "STEP"), { status: 422 });
  await dosen.control(s1, "START");
  await sleep(2_600);
  const paused = await dosen.control(s1, "PAUSE");
  assert.ok(paused.seq >= 2 && paused.seq <= 3, `seq setelah 2,6 detik: ${paused.seq}`);
  await sleep(1_500);
  assert.equal((await saved(s1)).seq, paused.seq, "pasar tetap berjalan saat dijeda");
  assert.equal((await dosen.control(s1, "STEP")).seq, paused.seq + 1);
  await dosen.control(s1, "SET_SPEED", { speed: 20 });
  await dosen.control(s1, "RESUME");
  await sleep(2_000);
  const reset = await dosen.control(s1, "RESET", { clearHistory: false });
  assert.deepEqual([reset.status, reset.seq, reset.runNo], ["IDLE", 0, 2]);
  await checkSeq(s1);
  console.log("mulai, jeda, maju 1 tick, ubah kecepatan, lanjut, reset");

  step("Berjalan tanpa browser");
  await dosen.control(s1, "SET_SPEED", { speed: 5 });
  await dosen.control(s1, "START");
  c1.ws.close();
  await sleep(1_000);
  const alone = (await saved(s1)).seq;
  await sleep(20_000);
  const gained = (await saved(s1)).seq - alone;
  console.log(`bertambah ${gained} tick dalam 20 detik pada 5x (harapan sekitar 100)`);
  assert.ok(gained >= 90 && gained <= 110);

  step("Engine mati paksa di tengah pasar");
  engine.kill();
  await sleep(1_000);
  const dead = (await saved(s1)).seq;
  await engine.start();
  await sleep(5_000);
  const self = (await saved(s1)).seq;
  console.log(`tanpa dipicu siapa pun: tick ${dead} menjadi ${self}`);
  const c3 = openClient(engineUrl, s1, dosen.token);
  await c3.ready;
  await sleep(5_000);
  const revived = (await saved(s1)).seq;
  console.log(`setelah satu browser tersambung: ${revived}`);
  assert.ok(revived > dead, "pasar tidak lanjut setelah engine mati");
  assert.ok(c3.ticks.length > 0);
  await dosen.control(s1, "PAUSE");
  await checkSeq(s1, 2);
  const { rows: audit } = await db.query("select count(*)::int n from audit_logs where session_id=$1 and action='ENGINE_RECOVERED'", [s1]);
  console.log(`tidak ada tick hilang atau ganda; catatan pemulihan: ${audit[0].n}`);
  c3.ws.close();

  step("Sesi berakhir sendiri");
  const s2 = await dosen.newSession(1);
  const c = openClient(engineUrl, s2, dosen.token);
  await c.ready;
  await dosen.control(s2, "SET_SPEED", { speed: 20 });
  await dosen.control(s2, "START");
  for (let i = 0; i < 40 && (await saved(s2)).status !== "ENDED"; i++) await sleep(1_000);
  assert.deepEqual([(await saved(s2)).status, await checkSeq(s2)], ["ENDED", 330]);
  await sleep(300);
  assert.equal(c.ticks.length, 330);
  assert.equal(c.sessions.at(-1).status, "ENDED");
  c.ws.close();
  console.log("330 tick, status ENDED, dan klien diberi tahu");

  step("Kecepatan dengan 30 koneksi (di laptop, bukan di Cloudflare)");
  const r = await runBench({ ...config, email, clients: 30, seconds: Number(process.env.SECONDS ?? 10) });
  report(r, 30);
  assert.deepEqual([r.different, r.gap, r.disconnected, r.firstSeq], [0, -1, 0, 1]);
  await checkSeq(r.sessionId);
  console.log("\nSEMUA UJI LULUS");
} finally {
  engine.dispose();
  await t.cleanup();
}
