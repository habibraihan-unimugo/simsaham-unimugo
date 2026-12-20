// Alat bersama untuk uji engine dan uji browser. Hanya untuk stack LOKAL.
import { createClient } from "@supabase/supabase-js";
import { execSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import pg from "pg";
import { devVars, localSupabase, root } from "./local.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const engineDir = join(root, "cloudflare-engine");
const healthy = (port) => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);

/** Engine di runtime Cloudflare lokal, dengan penyimpanan terpisah dari engine pengembangan. */
export function localEngine(port = 8787) {
  const state = join(engineDir, ".wrangler", `uji-${randomUUID().slice(0, 8)}`);
  let child;
  return {
    async start() {
      if (await healthy(port)) throw new Error(`Port ${port} sudah dipakai. Matikan dulu engine pengembangan (npm run dev:engine).`);
      // Windows kadang masih mengunci folder uji sebelumnya saat dihapus; bersihkan di sini.
      for (const name of existsSync(dirname(state)) ? readdirSync(dirname(state)) : []) {
        if (name.startsWith("uji-") && name !== basename(state)) rmSync(join(dirname(state), name), { recursive: true, force: true });
      }
      writeFileSync(join(engineDir, ".dev.vars"), devVars(localSupabase()));
      const args = [join(engineDir, "node_modules/wrangler/bin/wrangler.js"), "dev", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", state, "--show-interactive-dev-session=false"];
      child = spawn(process.execPath, args, { cwd: engineDir, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", WRANGLER_HIDE_BANNER: "true" } });
      let log = "";
      for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { log = (log + d).slice(-4000); if (process.env.VERBOSE) process.stdout.write(d); });
      for (let i = 0; i < 240 && child.exitCode === null; i++) {
        if (await healthy(port)) return;
        await sleep(250);
      }
      throw new Error(`Engine gagal menyala:\n${log}`);
    },
    /** Mematikan paksa seluruh proses, seperti server yang tiba-tiba mati. */
    kill() {
      if (!child || child.exitCode !== null) return;
      try {
        if (process.platform === "win32") execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
        else child.kill("SIGKILL");
      } catch {}
    },
    dispose() {
      this.kill();
      try {
        rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {}
    },
  };
}

/** Dosen sekali pakai beserta kelasnya. `cleanup` menghapus semua yang dibuatnya, dan hanya itu. */
export async function testClass() {
  const local = localSupabase();
  const db = new pg.Client({ connectionString: local.dbUrl });
  await db.connect();
  const tag = `uji${randomUUID().slice(0, 8)}`;
  const password = "rahasia-uji-123";
  const auth = { autoRefreshToken: false, persistSession: false };
  const admin = createClient(local.apiUrl, local.secretKey, { auth });

  async function createLecturer(name = "dosen") {
    const email = `${tag}.${name}@simsaham.test`;
    await db.query("insert into lecturer_allowlist (email) values ($1)", [email]);
    const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Dosen ${name}` } });
    if (error) throw error;
    return email;
  }
  return {
    local, db, admin, tag, password, createLecturer,
    nim: (n) => `${tag}-${n}`.toUpperCase(),
    async cleanup() {
      const classes = "(select k.id from classes k join auth.users u on u.id = k.lecturer_id where u.email like $1)";
      await db.query("begin");
      await db.query("alter table audit_logs disable trigger audit_logs_append_only");
      await db.query(`delete from audit_logs where session_id in (select id from simulation_sessions where class_id in ${classes})`, [`${tag}.%`]);
      await db.query(`delete from simulation_sessions where class_id in ${classes}`, [`${tag}.%`]);
      await db.query(`delete from classes where id in ${classes}`, [`${tag}.%`]);
      await db.query("alter table audit_logs enable trigger audit_logs_append_only");
      await db.query("delete from auth.users where email like $1", [`${tag}%`]);
      await db.query("delete from lecturer_allowlist where email like $1", [`${tag}.%`]);
      await db.query("commit");
      await db.end();
    },
  };
}
