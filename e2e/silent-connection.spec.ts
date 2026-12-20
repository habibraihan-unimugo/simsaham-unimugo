import net from "node:net";
import { expect, test } from "@playwright/test";
import { localEngine, testClass } from "../scripts/testing.mjs";
import { loginNim, seed } from "./fixtures";

const ENGINE_PORT = 8788;
const engine = localEngine(ENGINE_PORT);
const sockets = new Set<net.Socket>();
let frozen = false;
let proxy: net.Server;
let t: Awaited<ReturnType<typeof testClass>>;

/** Proxy di port 8787 yang bisa dibekukan: koneksi tetap terbuka, tetapi tidak ada data yang lewat. */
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
  return new Promise<void>((r) => proxy.listen(8787, r));
}

test.afterAll(async () => {
  for (const s of sockets) s.destroy();
  proxy?.close();
  engine.dispose();
  await t?.cleanup();
});

test("koneksi yang mati tanpa kabar terdeteksi, lalu layar menyusul sendiri", async ({ page }) => {
  t = await testClass();
  const demo = await seed(t, "Uji koneksi sunyi");
  await engine.start();
  await startProxy();
  const control = async (action: string) => {
    const res = await fetch(`http://127.0.0.1:${ENGINE_PORT}/sessions/${demo.sessionId}/control`, {
      method: "POST", headers: { Authorization: `Bearer ${demo.token}` }, body: JSON.stringify({ action }),
    });
    expect(res.status).toBe(200);
  };

  await page.emulateMedia({ colorScheme: "dark" });
  await loginNim(page, demo.nims[0]!);
  await page.goto(`/student/session?id=${demo.sessionId}`);
  const connection = page.getByTestId("connection");
  await expect(connection).toHaveAttribute("data-state", "live");

  // Pasar belum dimulai, jadi tidak ada tick: hanya balasan ping yang menjaga koneksi tetap dianggap hidup.
  let dropped = false;
  page.on("websocket", () => (dropped = true));
  await page.waitForTimeout(17_000);
  await expect(connection).toHaveAttribute("data-state", "live");
  expect(dropped).toBe(false);
  await control("START");
  const shown = async () => Number((await page.getByTestId("tick-seq").innerText()).replace(/\D/g, ""));
  await expect.poll(shown).toBeGreaterThan(1);

  frozen = true;
  const start = Date.now();
  await expect(connection).toHaveAttribute("data-state", "reconnecting", { timeout: 20_000 });
  console.log(`  koneksi sunyi terdeteksi setelah ${((Date.now() - start) / 1000).toFixed(1)} detik`);
  for (const s of sockets) s.destroy();
  frozen = false;
  await expect(connection).toHaveAttribute("data-state", "live", { timeout: 20_000 });

  const seq = async () => Number((await t.db.query("select last_seq from simulation_sessions where id=$1", [demo.sessionId])).rows[0].last_seq);
  await expect.poll(async () => (await seq()) - (await shown())).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath("gelap.png"), fullPage: true });
});
