"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { homeOf, LoadFailed, useProfile } from "@/components/guard";
import { Empty } from "@/components/ui";

/** Mengarahkan pengguna yang sudah masuk ke halamannya. Dengan `quiet`, tidak menampilkan apa pun. */
export function HomeRedirect({ quiet }: { quiet?: boolean }) {
  const router = useRouter();
  const { data: profile, loaded, failed, reload } = useProfile();
  useEffect(() => {
    if (profile) router.replace(homeOf(profile.role));
    else if (loaded && !quiet) router.replace("/login");
  }, [profile, loaded, quiet, router]);
  if (quiet) return null;
  return <main className="m-auto max-w-sm p-4">{failed ? <LoadFailed retry={reload} /> : <Empty>Memuat…</Empty>}</main>;
}
