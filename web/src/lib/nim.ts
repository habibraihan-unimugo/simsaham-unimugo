const DOMAIN = "@nim.simsaham.invalid"; // sama dengan private.nim_email() di database

/** Akun mahasiswa memakai email internal; yang ditampilkan adalah NIM-nya. */
export const nimOf = (email: string) => (email.endsWith(DOMAIN) ? email.slice(0, -DOMAIN.length).toUpperCase() : email);

export interface Student {
  nim: string;
  name: string;
}

/**
 * Membaca daftar yang ditempel dari Excel atau teks, satu mahasiswa per baris: NIM lalu nama.
 * Kolom nomor urut di depan dan baris judul dilewati. Baris lain yang tidak terbaca dikembalikan
 * di `invalid` agar bisa diperbaiki, bukan dibuang diam-diam.
 */
export function parseStudents(text: string): { students: Student[]; invalid: string[] } {
  const found = new Map<string, Student>();
  const invalid: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^\d{1,3}(?:\t+|[.)]\s+)/, "");
    if (!line || /^(?:no\.?[\s,;]+)?nim\b/i.test(line)) continue;
    const m = /^([0-9A-Za-z][0-9A-Za-z.-]{2,29})[\s,;]+(.+)$/.exec(line);
    const name = m?.[2]?.replace(/[\s,;]+$/, "").replace(/\s+/g, " ");
    if (m && name && name.length <= 120 && /\d/.test(m[1]!)) found.set(m[1]!.toUpperCase(), { nim: m[1]!.toUpperCase(), name });
    else invalid.push(line);
  }
  return { students: [...found.values()], invalid };
}
