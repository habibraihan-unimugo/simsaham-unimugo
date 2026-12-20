import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/auth/auth-forms";
import type { Profile } from "@/lib/types";

export function AppShell({ profile, children, wide }: { profile: Profile; children: ReactNode; wide?: boolean }) {
  const width = wide ? "max-w-[1680px]" : "max-w-5xl";
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className={`mx-auto flex w-full items-center justify-between gap-4 px-4 py-2 ${width}`}>
          <Link href="/" className="font-semibold tracking-wide text-accent">SIMSAHAM</Link>
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <span className="truncate">
              {profile.full_name} <span className="text-muted">({profile.role === "lecturer" ? "Dosen" : "Mahasiswa"})</span>
            </span>
            <LogoutButton role={profile.role} />
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 py-5 ${width}`}>{children}</main>
      <footer className="px-4 py-3 text-center text-xs text-muted">
        Harga dan volume di aplikasi ini hasil simulasi komputer, bukan data Bursa Efek Indonesia.
      </footer>
    </>
  );
}
