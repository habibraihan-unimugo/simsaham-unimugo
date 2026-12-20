import type { Metadata } from "next";
import { Suspense } from "react";
import { LecturerSession } from "@/components/pages/sessions";

export const metadata: Metadata = { title: "Kontrol sesi" };

export default function Page() {
  return <Suspense><LecturerSession /></Suspense>;
}
