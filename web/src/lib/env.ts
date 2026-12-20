function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Variabel ${name} belum diisi. Salin .env.example menjadi .env.local.`);
  return value.replace(/\/+$/, "");
}

export const SUPABASE_URL = required(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");
export const SUPABASE_KEY = required(
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
);
export const ENGINE_URL = required(process.env.NEXT_PUBLIC_ENGINE_URL, "NEXT_PUBLIC_ENGINE_URL");
