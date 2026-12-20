// Akun, kelas, dan sesi contoh untuk stack LOKAL. Tidak bisa dijalankan terhadap database lain.
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { pathToFileURL } from "node:url";
import { localSupabase } from "./local.mjs";

export const PASSWORD = "demo12345";
export const LECTURER = "dosen@demo.test";
export const STUDENTS = [
  { nim: "2401001", name: "Siti Rahma" },
  { nim: "2401002", name: "Budi Santoso" },
  { nim: "2401003", name: "Dewi Lestari" },
];

export async function seedDemo(sessionName = "Pertemuan 1") {
  const s = localSupabase();
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  const db = new pg.Client({ connectionString: s.dbUrl });
  await db.connect();
  await db.query("insert into public.lecturer_allowlist (email, note) values ($1, 'akun demo') on conflict do nothing", [LECTURER]);
  await db.end();

  const admin = createClient(s.apiUrl, s.secretKey, options);
  const signIn = async (email, full_name) => {
    const made = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name } });
    if (made.error && made.error.code !== "email_exists") throw made.error;
    const client = createClient(s.apiUrl, s.publishableKey, options);
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw error;
    return client;
  };
  const ok = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  const dosen = await signIn(LECTURER, "Dr. Ahmad Fauzi");
  let [kelas] = ok(await dosen.from("classes").select("id").eq("name", "Manajemen Investasi A"));
  kelas ??= ok(await dosen.rpc("create_class", { p_name: "Manajemen Investasi A" }));
  ok(await dosen.rpc("add_students", { p_class_id: kelas.id, p_students: STUDENTS }));
  const sessionId = ok(await dosen.rpc("create_session", {
    p_class_id: kelas.id, p_name: sessionName, p_start_date: "2027-01-04", p_trading_days: 5,
    p_symbols: ["BBCA", "BBRI", "TLKM", "ASII", "ANTM", "UNVR", "KLBF", "GOTO"],
  }));
  return { sessionId, classId: kelas.id, ...s };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await seedDemo();
  console.log(`Data demo siap.
  Dosen     : ${LECTURER}, kata sandi ${PASSWORD}
  Mahasiswa : NIM ${STUDENTS.map((s) => s.nim).join(", ")} (tanpa kata sandi)`);
}
