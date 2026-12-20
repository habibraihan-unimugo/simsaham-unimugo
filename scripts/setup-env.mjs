// Membuat web/.env.local dan simulation-engine/.env untuk pengembangan lokal. File yang sudah ada tidak ditimpa.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { localSupabase, root } from "./local.mjs";

const s = localSupabase();
const set = (text, key, value) => text.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${value}`);

function create(target, example, values) {
  const path = join(root, target);
  if (existsSync(path)) return console.log(`${target} sudah ada, dibiarkan.`);
  let text = readFileSync(join(root, example), "utf8");
  for (const [k, v] of Object.entries(values)) text = set(text, k, v);
  writeFileSync(path, text);
  console.log(`${target} dibuat.`);
}

create("web/.env.local", "web/.env.example", {
  NEXT_PUBLIC_SUPABASE_URL: s.apiUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: s.publishableKey,
});
create("simulation-engine/.env", "simulation-engine/.env.example", { DATABASE_URL: s.dbUrl, SUPABASE_URL: s.apiUrl });
