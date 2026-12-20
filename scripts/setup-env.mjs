// Membuat berkas rahasia untuk pengembangan lokal. File yang sudah ada tidak ditimpa.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devVars, localSupabase, root } from "./local.mjs";

const s = localSupabase();
function create(target, text) {
  const path = join(root, target);
  if (existsSync(path)) return console.log(`${target} sudah ada, dibiarkan.`);
  writeFileSync(path, text);
  console.log(`${target} dibuat.`);
}
create("web/.env.local", `NEXT_PUBLIC_SUPABASE_URL=${s.apiUrl}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${s.publishableKey}\n`);
create("cloudflare-engine/.dev.vars", devVars(s));
