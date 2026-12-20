import type { ReactNode } from "react";

export function AuthShell({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="m-auto w-full max-w-sm p-4">
      <p className="text-sm font-semibold tracking-wide text-accent">SIMSAHAM</p>
      <h1 className="mt-1 text-2xl font-semibold text-balance">{title}</h1>
      <div className="mt-6 rounded-lg border border-line bg-surface p-5">{children}</div>
      {footer && <div className="mt-4 space-y-1 text-sm text-muted">{footer}</div>}
    </main>
  );
}
