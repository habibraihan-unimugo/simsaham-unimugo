import type { Metadata } from "next";
import { Suspense } from "react";
import { StudentSession } from "@/components/pages/sessions";

export const metadata: Metadata = { title: "Perdagangan" };

export default function Page() {
  return <Suspense><StudentSession /></Suspense>;
}
