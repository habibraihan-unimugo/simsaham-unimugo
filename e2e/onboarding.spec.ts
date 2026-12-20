import { expect, test } from "@playwright/test";
import { localEngine, testClass } from "../scripts/testing.mjs";
import { loginLecturer, loginNim } from "./fixtures";

const engine = localEngine();
let t: Awaited<ReturnType<typeof testClass>>;
test.beforeAll(async () => {
  t = await testClass();
  await engine.start();
});
test.afterAll(async () => {
  engine.dispose();
  await t.cleanup();
});

test("dosen menyiapkan kelas, lalu mahasiswa masuk dengan NIM saja", async ({ page, browser }, info) => {
  const email = await t.createLecturer();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/lecturer");
  await expect(page).toHaveURL(/\/login\/dosen$/); // belum masuk
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill("salah-sekali");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
  await loginLecturer(page, email, t.password);

  await page.getByLabel("Nama kelas").fill("Manajemen Investasi A");
  await page.getByRole("button", { name: "Buat kelas" }).click();
  await page.getByRole("link", { name: "Manajemen Investasi A" }).click();

  const list = page.getByLabel("Tambah mahasiswa");
  await list.fill("Siti Rahma tanpa nim");
  await expect(page.getByText(/1 baris belum terbaca/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Simpan" })).toBeDisabled();
  // Persis seperti tabel Excel yang ditempel: judul, nomor urut, kolom dipisah tab.
  await list.fill(`No\tNIM\tNama\n1\t${t.nim(1)}\tSiti Rahma\n2\t${t.nim(2).toLowerCase()}\tBudi Santoso\n`);
  await page.getByRole("button", { name: "Simpan 2 mahasiswa" }).click();
  await expect(page.getByText("2 mahasiswa tersimpan.")).toBeVisible();
  const roster = page.getByTestId("roster");
  await expect(roster.getByRole("listitem")).toHaveCount(2);
  await expect(roster).toContainText(t.nim(2));
  await expect(roster.getByText("belum pernah masuk")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("kelas.png"), fullPage: true });

  await page.getByLabel("Nama sesi").fill("Pertemuan Perdana");
  await page.getByText("MDKA", { exact: true }).click();
  await page.getByRole("button", { name: "Buat sesi" }).click();
  await expect(page).toHaveURL(/\/lecturer\/session\?id=/);
  await expect(page.getByRole("heading", { name: "Pertemuan Perdana" })).toBeVisible();
  await expect(page.getByTestId("quote-MDKA")).toBeVisible();
  const sessionUrl = new URL(page.url());

  const student = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  student.on("pageerror", (e) => errors.push(e.message));
  await student.goto("/student");
  await expect(student).toHaveURL(/\/login$/);
  await student.getByLabel("NIM").fill("999999");
  await student.getByRole("button", { name: "Masuk" }).click();
  await expect(student.getByText("NIM ini belum terdaftar.")).toBeVisible();
  await student.screenshot({ path: info.outputPath("masuk.png") });
  await loginNim(student, t.nim(1).toLowerCase());
  await expect(student.getByText("Siti Rahma")).toBeVisible();
  await student.getByRole("link", { name: "Pertemuan Perdana" }).click();
  await expect(student.getByTestId("connection")).toHaveAttribute("data-state", "live");
  await student.reload(); // tetap masuk, tanpa mengetik NIM lagi
  await expect(student.getByTestId("connection")).toHaveAttribute("data-state", "live");
  await expect(page.getByTestId("online")).toHaveText("1 dari 1");

  await student.goto(`/lecturer/session${sessionUrl.search}`);
  await expect(student).toHaveURL(/\/student$/); // halaman dosen tertutup untuk mahasiswa
  await student.goto("/student/session?id=00000000-0000-4000-8000-000000000000");
  await expect(student.getByText("Halaman tidak ditemukan")).toBeVisible();

  await page.getByRole("link", { name: "Kembali ke kelas" }).click();
  await expect(roster.getByText("belum pernah masuk")).toHaveCount(1);
  await page.getByRole("button", { name: "Keluarkan Budi Santoso" }).click();
  await page.getByRole("button", { name: "Keluarkan", exact: true }).click();
  await expect(roster.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await expect(page).toHaveURL(/\/login\/dosen$/);
  expect(errors).toEqual([]);
});

test("halaman disajikan dengan header keamanan", async ({ request }) => {
  const login = await request.get("/login");
  expect(login.headers()).toMatchObject({ "x-frame-options": "DENY", "x-content-type-options": "nosniff" });
  expect((await request.get("/tidak-ada")).status()).toBe(404);
});
