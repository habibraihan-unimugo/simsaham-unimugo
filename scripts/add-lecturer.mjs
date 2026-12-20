// npm run lecturer:add -- nama@kampus.ac.id [email lain ...]
// Memakai DATABASE_URL di simulation-engine/.env, jadi berlaku untuk lokal maupun produksi.
import { join } from "node:path";
import pg from "pg";
import { root } from "./local.mjs";

const emails = process.argv.slice(2).map((e) => e.trim().toLowerCase());
if (!emails.length || emails.some((e) => !/^[^\s@]+@[^\s@]+$/.test(e))) {
  console.error("Pemakaian: npm run lecturer:add -- nama@kampus.ac.id");
  process.exit(1);
}
process.loadEnvFile(join(root, "simulation-engine/.env"));
const ssl = process.env.DATABASE_SSL === "true"
  ? process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT.replace(/\\n/g, "\n") } : { rejectUnauthorized: false }
  : undefined;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl });
await db.connect();
for (const email of emails) {
  await db.query("insert into public.lecturer_allowlist (email) values ($1) on conflict do nothing", [email]);
  const { rows } = await db.query("select role from public.profiles where email = $1", [email]);
  console.log(`${email}: terdaftar sebagai dosen${rows[0] ? ` (akun sudah ada, peran sekarang: ${rows[0].role})` : ", berlaku saat akunnya dibuat dan emailnya dikonfirmasi"}`);
}
await db.end();
