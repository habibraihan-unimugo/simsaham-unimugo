import Link from "next/link";

export default function NotFound() {
  return (
    <main className="m-auto max-w-md p-6 text-center">
      <h1 className="text-xl font-semibold">Halaman tidak ditemukan</h1>
      <p className="mt-2 text-sm text-muted">Tautannya salah, atau Anda tidak terdaftar di kelas tersebut.</p>
      <Link href="/" className="mt-4 inline-block text-sm font-medium text-accent underline">Kembali ke beranda</Link>
    </main>
  );
}
