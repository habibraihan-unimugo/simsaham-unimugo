import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { testClass } from "../scripts/testing.mjs";

type TestClass = Awaited<ReturnType<typeof testClass>>;
export const SYMBOLS = ["BBCA", "BBRI", "TLKM", "ASII", "ANTM", "UNVR", "KLBF", "GOTO"];
export const NAMES = ["Siti Rahma", "Budi Santoso", "Dewi Lestari"];

/** Kelas sekali pakai dengan tiga mahasiswa dan satu sesi. */
export async function seed(t: TestClass, sessionName: string) {
  const email = await t.createLecturer();
  const client = createClient(t.local.apiUrl, t.local.publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const ok = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  const { session } = ok(await client.auth.signInWithPassword({ email, password: t.password }));
  const kelas = ok(await client.rpc("create_class", { p_name: "Kelas uji browser" })) as { id: string };
  const nims = NAMES.map((_, i) => t.nim(i + 1));
  ok(await client.rpc("add_students", { p_class_id: kelas.id, p_students: NAMES.map((name, i) => ({ nim: nims[i], name })) }));
  const sessionId = ok(await client.rpc("create_session", {
    p_class_id: kelas.id, p_name: sessionName, p_start_date: "2027-01-04", p_trading_days: 5, p_symbols: SYMBOLS,
  })) as string;
  return { email, nims, sessionId, token: session!.access_token };
}

export async function loginLecturer(page: Page, email: string, password: string) {
  await page.goto("/login/dosen");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/lecturer$/);
}

export async function loginNim(page: Page, nim: string) {
  await page.goto("/login");
  await page.getByLabel("NIM").fill(nim);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/student$/);
}
