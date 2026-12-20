// Mengukur engine Cloudflare: banyak koneksi, kecepatan 1x sampai 20x.
//
//   npm run bench
//
// Membaca cloudflare-engine/.env.bench (tidak ikut ke Git):
//   ENGINE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, LECTURER_EMAIL, LECTURER_PASSWORD
//   opsional: CLIENTS (bawaan 30), SECONDS per kecepatan (bawaan 20)
import { createClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import WebSocket from "ws";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SYMBOLS = ["BBCA", "BBRI", "TLKM", "ASII", "ANTM", "UNVR", "KLBF", "GOTO"];
const CLASS_NAME = "Uji kecepatan Cloudflare";

const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export async function connect({ engineUrl, supabaseUrl, publishableKey, email, password }) {
  const db = createClient(supabaseUrl, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { session } = ok(await db.auth.signInWithPassword({ email, password }));
  const token = session.access_token;
  const call = async (sessionId, path, body) => {
    const res = await fetch(`${engineUrl}/sessions/${sessionId}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    const reply = await res.json();
    if (!res.ok) throw Object.assign(new Error(`${path}: HTTP ${res.status} ${reply.error}`), { status: res.status });
    return reply;
  };
  return {
    db,
    token,
    control: (id, action, extra = {}) => call(id, "control", { action, ...extra }),
    stats: (id) => call(id, "stats"),
    async newSession(days = 5) {
      let [kelas] = ok(await db.from("classes").select("id").eq("name", CLASS_NAME));
      kelas ??= ok(await db.rpc("create_class", { p_name: CLASS_NAME }));
      return ok(await db.rpc("create_session", {
        p_class_id: kelas.id, p_name: `Uji ${new Date().toISOString().slice(0, 16)}`, p_symbols: SYMBOLS,
        p_start_date: "2027-01-04", p_trading_days: days,
      }));
    },
  };
}

/** Satu browser tiruan. Mencatat setiap tick beserta waktu tibanya. */
export function openClient(engineUrl, sessionId, token) {
  const ws = new WebSocket(`${engineUrl.replace(/^http/, "ws")}/ws?session=${sessionId}`);
  const client = { ws, ticks: [], sessions: [], orders: [], closed: null };
  client.ready = new Promise((resolve, reject) => {
    ws.on("open", () => ws.send(JSON.stringify({ type: "subscribe", sessionId, token })));
    ws.on("message", (raw) => {
      const at = performance.now();
      const text = String(raw);
      const m = JSON.parse(text);
      if (m.type === "subscribed") resolve();
      else if (m.type === "tick") client.ticks.push({ seq: m.seq, at, text });
      else if (m.type === "session") client.sessions.push(m);
      else if (m.type === "order") client.orders.push(m.order);
    });
    ws.on("close", (code) => {
      client.closed = code;
      reject(new Error(`WebSocket ditutup: ${code}`));
    });
    ws.on("error", reject);
  });
  client.ready.catch(() => {});
  return client;
}

const pct = (list, q) => {
  const v = list.toSorted((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : NaN;
};

export async function runBench(config) {
  const { engineUrl, clients: count = 30, seconds = 20, speeds = [1, 2, 5, 10, 20] } = config;
  const api = await connect(config);
  const sessionId = await api.newSession();
  const clients = [];
  for (let i = 0; i < count; i++) {
    clients.push(openClient(engineUrl, sessionId, api.token));
    if (i % 10 === 9) await sleep(200);
  }
  await Promise.all(clients.map((c) => c.ready));
  await api.control(sessionId, "START");

  const rows = [];
  let colo = null;
  for (const speed of speeds) {
    await api.control(sessionId, "SET_SPEED", { speed });
    await sleep(1_000);
    const from = performance.now();
    await sleep(seconds * 1_000);
    const to = performance.now();
    const stats = await api.stats(sessionId);
    colo = stats.colo;
    await sleep(300);

    const seen = clients[0].ticks.filter((t) => t.at >= from && t.at < to);
    const gaps = seen.slice(1).map((t, i) => t.at - seen[i].at);
    rows.push({
      speed: `${speed}x`,
      "target/detik": speed,
      "nyata/detik": +((seen.length / (to - from)) * 1_000).toFixed(2),
      "% target": Math.round((seen.length / (((to - from) / 1_000) * speed)) * 100),
      "jeda p50 ms": Math.round(pct(gaps, 0.5)),
      "jeda p95 ms": Math.round(pct(gaps, 0.95)),
      "jeda maks ms": Math.round(Math.max(...gaps)),
      "commit p50 ms": stats.commitMs?.p50,
      "commit p95 ms": stats.commitMs?.p95,
      gagal: stats.failures,
    });
  }
  await api.control(sessionId, "PAUSE");
  await sleep(1_000);

  // Setiap klien harus menerima teks yang sama persis, tanpa nomor yang terlewat.
  const base = clients[0].ticks.map((t) => t.text);
  const different = clients.filter((c) => c.ticks.length !== base.length || c.ticks.some((t, i) => t.text !== base[i])).length;
  const gap = clients[0].ticks.findIndex((t, i, all) => i > 0 && t.seq !== all[i - 1].seq + 1);
  const disconnected = clients.filter((c) => c.closed !== null).length;
  await api.control(sessionId, "END");
  for (const c of clients) c.ws.close();
  return { sessionId, colo, rows, totalTicks: base.length, different, gap, disconnected, firstSeq: clients[0].ticks[0]?.seq };
}

export function report(r, count) {
  console.table(r.rows);
  console.log(`Lokasi engine (kode bandara): ${r.colo ?? "tidak diketahui"}`);
  console.log(`Klien: ${count}, terputus: ${r.disconnected}, isi berbeda: ${r.different}, tick terlewat: ${r.gap === -1 ? "tidak ada" : "ADA"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = fileURLToPath(new URL(".env.bench", import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
  const e = process.env;
  for (const k of ["ENGINE_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "LECTURER_EMAIL", "LECTURER_PASSWORD"]) {
    if (!e[k]) throw new Error(`${k} belum diisi di cloudflare-engine/.env.bench`);
  }
  const clients = Number(e.CLIENTS ?? 30);
  report(
    await runBench({
      engineUrl: e.ENGINE_URL.replace(/\/+$/, ""), supabaseUrl: e.SUPABASE_URL, publishableKey: e.SUPABASE_PUBLISHABLE_KEY,
      email: e.LECTURER_EMAIL, password: e.LECTURER_PASSWORD, clients, seconds: Number(e.SECONDS ?? 20),
    }),
    clients,
  );
}
