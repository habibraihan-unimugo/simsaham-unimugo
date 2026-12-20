import type { Metadata } from "next";
import { Suspense } from "react";
import { ClassDetail } from "@/components/pages/class-detail";

export const metadata: Metadata = { title: "Detail kelas" };

export default function Page() {
  return <Suspense><ClassDetail /></Suspense>;
}
