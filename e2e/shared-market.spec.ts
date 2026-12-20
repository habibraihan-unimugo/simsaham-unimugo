import { spawn, type ChildProcess } from "node:child_process";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { LECTURER, PASSWORD, seedDemo, STUDENTS } from "../scripts/seed-demo.mjs";
import { root } from "../scripts/local.mjs";

let demo: Awaited<ReturnType<typeof seedDemo>>;
let db: pg.Client;
let engine: ChildProcess;
const browsers: Browser[] = [];

const health = () => fetch("http://localhost:4000/health").then((r) => r.json()).catch(() => null);

async function startEngine() {
  engine = spawn(process.execPath, ["dist/index.js"], {
    cwd: `${root}/simulation-engine`,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, DATABASE_URL: demo.dbUrl, SUPABASE_URL: demo.apiUrl, PORT: "4000", WEB_ORIGINS: "http://localhost:3000" },
  });
  await expect.poll(async () => (await health())?.role).toBe("active");
}
async function killEngine() {
  const exit = new Promise((r) => engine.once("exit", r));
  engine.kill("SIGKILL");
  await exit;
}

interface Frame { at: number; raw: string }

/** Setiap pengguna memakai PROSES browser terpisah, bukan sekadar tab. */
async function open(email: string, path: string, channel: string | undefined) {
  const browser = await chromium.launch({ channel });
  browsers.push(browser);
  const page = await browser.newPage({ baseURL: "http://localhost:3000", viewport: { width: 1440, height: 1000 } });
  const ticks: Frame[] = [];
  const errors: string[] = [];
  page.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => {
    const raw = String(payload);
    if (raw.startsWith('{"type":"tick"')) ticks.push({ at: performance.now(), raw });
  }));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.waitForURL(/\/(student|lecturer)$/);
  await page.goto(path);
  await live(page);
  return { browser, page, ticks, errors };
}
const live = (page: Page) => expect(page.getByTestId("connection")).toHaveAttribute("data-state", "live", { timeout: 30_000 });
const status = (page: Page, s: string) => expect(page.getByTestId("session-status")).toHaveAttribute("data-status", s);
const seqOf = async () => Number((await db.query("select last_seq from simulation_sessions where id=$1", [demo.sessionId])).rows[0].last_seq);
const shownSeq = async (page: Page) => Number((await page.getByTestId("tick-seq").innerText()).replace(/\D/g, ""));
const quotes = (page: Page) =>
  page.locator("[data-testid^=quote-]").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute("data-testid"), e.getAttribute("data-price")])));

test.beforeAll(async () => {
  demo = await seedDemo(`Uji dua browser ${new Date().toISOString().slice(11, 19)}`);
  db = new pg.Client({ connectionString: demo.dbUrl });
  await db.connect();
  await startEngine();
});
test.afterAll(async () => {
  for (const b of browsers) await b.close().catch(() => {});
  await db.query("update simulation_sessions set status='ENDED' where id=$1 and status='RUNNING'", [demo.sessionId]);
  await db.end();
  await killEngine();
});

test("satu pasar bersama, dari awal sampai pulih dari gangguan", async ({ channel }, info) => {
  const path = (role: string) => `/${role}/sessions/${demo.sessionId}`;
  const shot = (page: Page, name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const dosen = await open(LECTURER, path("lecturer"), channel);
  const a = await open(STUDENTS[0]!, path("student"), channel);
  const b = await open(STUDENTS[1]!, path("student"), channel);

  await test.step("kontrol dosen sampai ke semua layar", async () => {
    await expect(a.page.getByTestId("submit-order")).toBeDisabled();
    await dosen.page.getByRole("button", { name: "5x", exact: true }).click();
    await dosen.page.getByRole("button", { name: "Mulai pasar" }).click();
    for (const u of [a, b, dosen]) {
      await status(u.page, "RUNNING");
      await expect(u.page.getByTestId("speed")).toHaveText("5x");
    }
    await expect(dosen.page.getByTestId("online")).toHaveText("2 dari 3");
  });

  await test.step("order mahasiswa dieksekusi dan terlihat dosen", async () => {
    await a.page.getByTestId("quote-BBCA").click();
    await a.page.getByLabel("Jumlah lot").fill("10");
    await a.page.getByTestId("submit-order").click();
    await expect(a.page.getByText(/Membeli 10 lot BBCA/)).toBeVisible();
    await expect(a.page.getByRole("cell", { name: "BBCA" })).toBeVisible();
    await expect(dosen.page.getByTestId("trade-feed")).toContainText("Siti Rahma");
    await expect(dosen.page.getByTestId("trade-feed")).toContainText("Beli 10 lot BBCA");
    await expect(b.page.getByText("Belum ada saham.")).toBeVisible();
  });

  await test.step("dua browser menerima tick yang identik", async () => {
    const from = await seqOf();
    await expect.poll(() => a.ticks.length >= 60 && b.ticks.length >= 60, { timeout: 40_000 }).toBe(true);
    await dosen.page.getByRole("button", { name: "Jeda", exact: true }).click();
    await status(a.page, "PAUSED");
    await status(b.page, "PAUSED");
    const seq = await seqOf();
    for (const u of [a, b, dosen]) await expect.poll(() => shownSeq(u.page)).toBe(seq);

    expect(a.ticks.map((t) => t.raw)).toEqual(b.ticks.map((t) => t.raw));
    const bySeq = (x: Frame) => JSON.parse(x.raw).seq as number;
    expect(a.ticks.map(bySeq)).toEqual(Array.from({ length: seq }, (_, i) => i + 1));
    expect(seq).toBeGreaterThan(from);
    expect(await quotes(a.page)).toEqual(await quotes(b.page));
    expect(await quotes(a.page)).toEqual(await quotes(dosen.page));
    expect(await a.page.getByTestId("server-time").innerText()).toBe(await b.page.getByTestId("server-time").innerText());
    const gap = a.ticks.map((t, i) => Math.abs(t.at - b.ticks[i]!.at)).sort((x, y) => x - y);
    console.log(`  ${gap.length} tick identik; selisih waktu tiba antar browser: median ${gap[gap.length >> 1]!.toFixed(1)} ms, p95 ${gap[Math.floor(gap.length * 0.95)]!.toFixed(1)} ms, maks ${gap.at(-1)!.toFixed(1)} ms`);
  });
  await shot(a.page, "mahasiswa");
  await shot(dosen.page, "dosen");

  await test.step("maju satu tick", async () => {
    const seq = await seqOf();
    await dosen.page.getByRole("button", { name: "Maju 1 tick" }).click();
    for (const u of [a, b]) await expect.poll(() => shownSeq(u.page)).toBe(seq + 1);
    await dosen.page.getByRole("button", { name: "Lanjutkan" }).click();
    await status(a.page, "RUNNING");
  });

  await test.step("engine mati mendadak: klien tahu, lalu menyusul tanpa celah", async () => {
    await killEngine();
    await expect(a.page.getByTestId("connection")).toHaveAttribute("data-state", "reconnecting");
    await expect(a.page.getByTestId("submit-order")).toBeDisabled();
    await shot(a.page, "terputus");
    const dead = await seqOf();
    await startEngine();
    for (const u of [a, b, dosen]) await live(u.page);
    await expect.poll(seqOf).toBeGreaterThan(dead + 10);
    await dosen.page.getByRole("button", { name: "Jeda", exact: true }).click();
    await status(a.page, "PAUSED");
    const seq = await seqOf();
    for (const u of [a, b]) await expect.poll(() => shownSeq(u.page)).toBe(seq);
    const { rows } = await db.query("select symbol, current_price::float p from session_stocks where session_id=$1", [demo.sessionId]);
    expect(await quotes(a.page)).toEqual(Object.fromEntries(rows.map((r) => [`quote-${r.symbol}`, String(r.p)])));
    expect(await quotes(b.page)).toEqual(await quotes(a.page));
  });

  await test.step("pasar berjalan walau SEMUA browser ditutup", async () => {
    await dosen.page.getByRole("button", { name: "Lanjutkan" }).click();
    await status(a.page, "RUNNING");
    const errors = [a, b, dosen].flatMap((u) => u.errors);
    for (const u of [a, b, dosen]) await u.browser.close();
    const closed = await seqOf();
    await expect.poll(seqOf, { timeout: 20_000 }).toBeGreaterThan(closed + 20);
    const again = await open(STUDENTS[0]!, path("student"), channel);
    await expect.poll(() => shownSeq(again.page)).toBeGreaterThan(closed + 20);
    await expect(again.page.getByRole("cell", { name: "BBCA" })).toBeVisible(); // portofolio utuh
    expect([...errors, ...again.errors]).toEqual([]);
    await again.browser.close();
  });

  await test.step("reset mengembalikan semua layar, riwayat lama bisa ditinjau", async () => {
    const d = await open(LECTURER, path("lecturer"), channel);
    const m = await open(STUDENTS[0]!, path("student"), channel);
    await d.page.getByRole("button", { name: "Reset…" }).click();
    await d.page.getByRole("button", { name: "Reset sesi" }).click();
    for (const u of [d, m]) await status(u.page, "IDLE");
    await expect(m.page.getByTestId("equity")).toHaveText("Rp100.000.000");
    await expect(m.page.getByText("Belum ada saham.")).toBeVisible();
    await expect(d.page.getByTestId("audit")).toContainText("Mereset sesi");
    await d.page.goto(`/sessions/${demo.sessionId}/replay`);
    await d.page.getByLabel("Putaran").selectOption("1");
    await expect(d.page.getByText(/^\d+\/\d+$/)).not.toHaveText("0/0");
    await shot(d.page, "tinjau-ulang");
    await m.page.setViewportSize({ width: 390, height: 844 });
    await shot(m.page, "ponsel");
    expect(await m.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect([...d.errors, ...m.errors]).toEqual([]);
  });
});
