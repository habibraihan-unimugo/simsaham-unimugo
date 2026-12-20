import type { Metadata } from "next";
import { Suspense } from "react";
import { ReplaySession } from "@/components/pages/sessions";

export const metadata: Metadata = { title: "Tinjau ulang" };

export default function Page() {
  return <Suspense><ReplaySession /></Suspense>;
}
