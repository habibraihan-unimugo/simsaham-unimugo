import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** Tujuan tautan dari email konfirmasi pendaftaran dan atur ulang kata sandi. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = request.nextUrl.searchParams.get("next") ?? "/";
  // Hanya path internal, agar tautan ini tidak bisa dipakai mengalihkan ke situs lain.
  const safeNext = /^\/(?![/\\])/.test(next) ? next : "/";
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext, request.url));
  }
  // Terjadi bila tautan dibuka di perangkat lain; emailnya sendiri sudah terkonfirmasi.
  return NextResponse.redirect(new URL("/login?pesan=tautan", request.url));
}
