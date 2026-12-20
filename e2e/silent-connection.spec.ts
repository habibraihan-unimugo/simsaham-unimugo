import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { root } from "../scripts/local.mjs";
import { PASSWORD, seedDemo, STUDENTS } from "../scripts/seed-demo.mjs";

const ENGINE_PORT = 4001;
const sockets = new Set<net.Socket>();
let frozen = false;
let engine: ChildProcess;
let proxy: net.Server;

/** Proxy di port 4000 yang bisa dibekukan: koneksi tetap terbuka, tetapi tidak ada data yang lewat. */
function startProxy() {
  proxy = net.createServer((client) => {
    const upstream = net.connect(ENGINE_PORT, "127.0.0.1");
    for (const [from, to] of [[client, upstream], [upstream, client]] as const) {
      sockets.add(from);
      from.on("data", (d) => void (frozen || to.write(d)));
      from.on("error", () => {});
      from.on("close", () => (sockets.delete(from), to.destroy()));
    }
  });
  return new Promise<void>((r) => proxy.listen(4000, r));
}

test.afterAll(async () => {
  for (const s of sockets) s.destroy();
  proxy?.close();
  engine?.kill("SIGKILL");
});

test("koneksi yang mati tanpa kabar terdeteksi, lalu layar menyusul sendiri", async ({ page }) => {
  const demo = await seedDemo("Uji koneksi sunyi");
  const db = new pg.Client({ connectionString: demo.dbUrl });
  await db.connect();
  await db.query("update simulation_sessions set status='RUNNING', status_changed_at=now() where id=$1", [demo.sessionId]);
  engine = spawn(process.execPath, ["dist/index.js"], {
    cwd: `${root}/simulation-engine`,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, DATABASE_URL: demo.dbUrl, SUPABASE_URL: demo.apiUrl, PORT: String(ENGINE_PORT), WEB_ORIGINS: "http://localhost:3000" },
  });
  await expect.poll(() => fetch(`http://127.0.0.1:${ENGINE_PORT}/health`).then((r) => r.json()).then((h) => h.role).catch(() => null)).toBe("active");
  await startProxy();

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  await page.getByLabel("Email").fill(STUDENTS[0]!);
  await page.getByLabel("Kata sandi").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.waitForURL(/\/student$/);
  await page.goto(`/student/sessions/${demo.sessionId}`);
  const connection = page.getByTestId("connection");
  await expect(connection).toHaveAttribute("data-state", "live");

  frozen = true;
  const start = Date.now();
  await expect(connection).toHaveAttribute("data-state", "reconnecting", { timeout: 20_000 });
  console.log(`  koneksi sunyi terdeteksi setelah ${((Date.now() - start) / 1000).toFixed(1)} detik`);
  for (const s of sockets) s.destroy();
  frozen = false;
  await expect(connection).toHaveAttribute("data-state", "live", { timeout: 20_000 });

  const seq = async () => Number((await db.query("select last_seq from simulation_sessions where id=$1", [demo.sessionId])).rows[0].last_seq);
  await expect.poll(async () => (await seq()) - Number((await page.getByTestId("tick-seq").innerText()).replace(/\D/g, ""))).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath("gelap.png"), fullPage: true });
  await db.query("update simulation_sessions set status='ENDED' where id=$1", [demo.sessionId]);
  await db.end();
});
