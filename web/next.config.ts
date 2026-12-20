import type { NextConfig } from "next";

// Diekspor menjadi berkas statis dan disajikan Cloudflare. Seluruh data diambil browser langsung
// dari Supabase, dan dijaga RLS di sana. Header keamanan ada di public/_headers.
const nextConfig: NextConfig = {
  output: "export",
  // Repo ini berisi beberapa package-lock.json; akar aplikasi web adalah folder ini.
  outputFileTracingRoot: process.cwd(),
  turbopack: {
    root: process.cwd(),
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
