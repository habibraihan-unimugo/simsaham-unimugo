import type { NextConfig } from "next";

// Seluruh halaman bersifat pribadi per pengguna, jadi tidak ada yang di-cache bersama.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Repo ini berisi beberapa package-lock.json; akar aplikasi web adalah folder ini.
  outputFileTracingRoot: process.cwd(),
  turbopack: {
    root: process.cwd(),
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
