import { expect, test } from "@playwright/test";
import pg from "pg";
import { localSupabase } from "../scripts/local.mjs";
import { seedDemo, LECTURER, PASSWORD } from "../scripts/seed-demo.mjs";

const local = localSupabase();

/** Tautan terbaru dari kotak surat lokal (Mailpit). */
async function mailLink(to: string): Promise<string> {
  let link = "";
  await expect.poll(async () => {
    const list = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    if (!list.messages?.length) return false;
    const mail = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${list.messages[0].ID}`)).json();
    link = /href="([^"]+)"/.exec(mail.HTML)?.[1]?.replaceAll("&amp;", "&") ?? "";
    return link !== "";
  }).toBe(true);
  return link;
}

test("mahasiswa mendaftar, mengonfirmasi email, lalu bergabung dengan kode kelas", async ({ page }) => {
  const { joinCode } = await seedDemo("Sesi pendaftaran");
  const email = `baru.${Date.now()}@demo.test`;
  await page.goto("/register");
  await page.getByLabel("Nama lengkap").fill("Rina Wulandari");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill(PASSWORD);
  await page.getByRole("button", { name: "Daftar" }).click();
  await expect(page.getByText(/Tautan konfirmasi sudah dikirim/)).toBeVisible();

  await page.goto("/student");
  await expect(page).toHaveURL(/\/login/); // belum boleh masuk sebelum konfirmasi

  await page.goto(await mailLink(email));
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByText("Rina Wulandari")).toBeVisible();

  await page.getByLabel("Kode kelas").fill("SALAH123");
  await page.getByRole("button", { name: "Gabung" }).click();
  await expect(page.getByText("Kode kelas tidak ditemukan")).toBeVisible();
  await page.getByLabel("Kode kelas").fill(joinCode.toLowerCase());
  await page.getByRole("button", { name: "Gabung" }).click();
  await expect(page.getByText("Manajemen Investasi A")).toBeVisible();

  await page.goto("/lecturer");
  await expect(page).toHaveURL(/\/student$/); // halaman dosen tertutup untuk mahasiswa

  const db = new pg.Client({ connectionString: local.dbUrl });
  await db.connect();
  await db.query("delete from auth.users where email = $1", [email]);
  await db.end();
});

test("dosen membuat kelas dan sesi dari antarmuka", async ({ page }) => {
  await seedDemo("Sesi dosen");
  await page.goto("/login");
  await page.getByLabel("Email").fill(LECTURER);
  await page.getByLabel("Kata sandi").fill("salah-sekali");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
  await page.getByLabel("Kata sandi").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/lecturer$/);

  const name = `Kelas Uji ${Date.now()}`;
  await page.getByLabel("Nama kelas").fill(name);
  await page.getByRole("button", { name: "Buat kelas" }).click();
  await page.getByRole("link", { name }).click();
  await expect(page.getByTestId("join-code")).toHaveText(/^[A-Z2-9]{8}$/);
  await page.getByLabel("Nama sesi").fill("Pertemuan Perdana");
  await page.getByText("MDKA", { exact: true }).click();
  await page.getByRole("button", { name: "Buat sesi" }).click();
  await expect(page).toHaveURL(/\/lecturer\/sessions\//);
  await expect(page.getByRole("heading", { name: "Pertemuan Perdana" })).toBeVisible();
  await expect(page.getByTestId("quote-MDKA")).toBeVisible();
});
