import type { Metadata } from "next";
import { Suspense } from "react";
import { StudentHome } from "@/components/pages/student-home";

export const metadata: Metadata = { title: "Kelas saya" };

export default function Page() {
  return <Suspense><StudentHome /></Suspense>;
}
