import type { Metadata } from "next";
import { Suspense } from "react";
import { LecturerHome } from "@/components/pages/lecturer-home";

export const metadata: Metadata = { title: "Kelas" };

export default function Page() {
  return <Suspense><LecturerHome /></Suspense>;
}
