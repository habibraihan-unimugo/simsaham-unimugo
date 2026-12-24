import type { ReactNode } from "react";
import type { Rated, Rating } from "@/lib/fundamentals";

/** Warna penilaian. Selalu dipasangkan dengan label teks, tidak pernah warna saja. */
export const RATING_TEXT: Record<Rating, string> = {
  good: "text-up",
  mid: "text-ink",
  bad: "text-down",
  na: "text-muted",
};

export function RatingBadge({ rating, label }: { rating: Rating; label: string }) {
  return <span className={`text-xs font-medium whitespace-nowrap ${RATING_TEXT[rating]}`}>{label}</span>;
}

/** Kartu satu metrik: nama, nilai, label penilaian, dan rumus atau pembanding. */
export function Card({ name, value, rated, hint }: { name: string; value: string; rated: Rated; hint: ReactNode }) {
  return (
    <div className="rounded-md border border-line p-3">
      <h3 className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5 text-xs font-medium text-muted">
        <span>{name}</span>
        <RatingBadge {...rated} />
      </h3>
      <div className="num mt-1 text-base font-semibold">{value}</div>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  );
}
