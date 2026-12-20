import type { ButtonHTMLAttributes, ReactNode } from "react";
import { STATUS_LABEL } from "@/lib/format";
import type { SessionStatus } from "@/lib/types";

const VARIANTS = {
  primary: "bg-accent text-accent-ink hover:opacity-90",
  secondary: "border border-line bg-surface text-ink hover:bg-raised",
  danger: "border border-down text-down hover:bg-raised",
  buy: "bg-up-solid text-white hover:opacity-90",
  sell: "bg-down-solid text-white hover:opacity-90",
} as const;

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type="button"
      className={`min-h-10 rounded-md px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function Panel({ title, action, children, className = "" }: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`min-w-0 rounded-lg border border-line bg-surface ${className}`}>
      {title && (
        <header className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-muted">{children}</p>;
}

export function Notice({ tone, children }: { tone: "error" | "ok" | "warn"; children: ReactNode }) {
  const style = {
    error: "border-down text-down",
    ok: "border-up text-up",
    warn: "border-warn bg-warn-bg text-warn",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${style}`}>
      {children}
    </p>
  );
}

const STATUS_STYLE: Record<SessionStatus, { mark: string; className: string }> = {
  IDLE: { mark: "○", className: "text-muted" },
  RUNNING: { mark: "▶", className: "text-up" },
  PAUSED: { mark: "❚❚", className: "text-warn" },
  ENDED: { mark: "■", className: "text-muted" },
  ARCHIVED: { mark: "■", className: "text-muted" },
};

export function StatusBadge({ status }: { status: SessionStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span data-testid="session-status" data-status={status} className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${s.className}`}>
      <span aria-hidden className="text-[0.65rem]">{s.mark}</span>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Stat({ label, value, detail, testId }: { label: string; value: ReactNode; detail?: ReactNode; testId?: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div data-testid={testId} className="num text-lg font-semibold">{value}</div>
      {detail && <div className="num text-xs">{detail}</div>}
    </div>
  );
}

export const th = "px-3 py-2 text-left text-xs font-medium text-muted whitespace-nowrap";
export const thr = "px-3 py-2 text-right text-xs font-medium text-muted whitespace-nowrap";
export const td = "px-3 py-2 text-left";
export const tdr = "px-3 py-2 text-right num";
