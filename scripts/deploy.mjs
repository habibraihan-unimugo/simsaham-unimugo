// npm run deploy: membangun web untuk Supabase Cloud, lalu memasang web dan engine ke Cloudflare.
// Alamat dan publishable key dibaca dari cloudflare-engine/.env.bench.
import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { root } from "./local.mjs";

const engineDir = join(root, "cloudflare-engine");
const file = join(engineDir, ".env.bench");
if (existsSync(file)) process.loadEnvFile(file);
const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!/^https:\/\//.test(url)) stop("SUPABASE_URL di cloudflare-engine/.env.bench harus alamat Supabase Cloud (https://...).");
// Kunci ini ikut terkirim ke browser mahasiswa, jadi secret key tidak boleh lolos ke sini.
if (!key.startsWith("sb_publishable_")) stop("SUPABASE_PUBLISHABLE_KEY harus diawali sb_publishable_. Jangan memakai secret key.");

const out = join(root, "web/out");
const run = (cwd, command, env = {}) => execSync(command, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
try {
  rmSync(out, { recursive: true, force: true });
  run(engineDir, "npm run typecheck");
  run(join(root, "web"), "npm run build", { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key });
  run(engineDir, ["npx wrangler deploy", ...process.argv.slice(2)].join(" ")); // misalnya: npm run deploy -- --dry-run
} finally {
  // Hasil build ini menunjuk ke database produksi; jangan sampai terpakai oleh uji lokal.
  rmSync(out, { recursive: true, force: true });
}
