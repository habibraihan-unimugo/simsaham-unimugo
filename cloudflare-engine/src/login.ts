import { EngineDb, supabaseUrl, type Env } from './supabase.js';

interface Session {
  access_token: string;
  refresh_token: string;
}

class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`Supabase Auth: HTTP ${status} ${code}`);
  }
}

async function auth<T>(env: Env, method: string, path: string, body: object): Promise<T> {
  const key = env.SUPABASE_SECRET_KEY;
  const res = await fetch(`${supabaseUrl(env)}/auth/v1/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', apikey: key, ...(key.startsWith('eyJ') && { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const reply = (await res.json().catch(() => ({}))) as { error_code?: string; code?: string };
  if (!res.ok) throw new AuthError(res.status, String(reply.error_code ?? reply.code ?? ''));
  return reply as T;
}

/**
 * Kata sandi internal akun NIM. Diturunkan dari secret key sehingga tidak disimpan di mana pun
 * dan tidak bisa ditebak; mahasiswa tidak pernah melihatnya.
 */
async function internalPassword(env: Env, email: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(env.SUPABASE_SECRET_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(`simsaham-nim:${email}`)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Masuk dengan NIM saja. Akun dibuat otomatis saat NIM yang terdaftar pertama kali dipakai. */
export async function loginWithNim(env: Env, nim: string): Promise<{ status: number; body: object }> {
  try {
    const student = await new EngineDb(env).nimLookup(nim);
    if (!student) return { status: 404, body: { error: 'NIM ini belum terdaftar. Periksa lagi, atau minta dosen menambahkannya.' } };

    const { email, name } = student;
    const password = await internalPassword(env, email);
    const signIn = () => auth<Session>(env, 'POST', 'token?grant_type=password', { email, password });

    let session: Session;
    if (student.userId) {
      session = await signIn().catch(async (err) => {
        if (!(err instanceof AuthError) || !['invalid_credentials', 'email_not_confirmed'].includes(err.code)) throw err;
        // Secret key pernah diganti: samakan kata sandi internalnya, lalu coba sekali lagi.
        await auth(env, 'PUT', `admin/users/${student.userId}`, { password, email_confirm: true });
        return signIn();
      });
    } else {
      await auth(env, 'POST', 'admin/users', { email, password, email_confirm: true, user_metadata: { full_name: name } }).catch((err) => {
        if (!(err instanceof AuthError) || err.code !== 'email_exists') throw err; // dua klik bersamaan
      });
      session = await signIn();
    }
    return { status: 200, body: { access_token: session.access_token, refresh_token: session.refresh_token } };
  } catch (err) {
    console.error('login NIM gagal', String(err));
    if (err instanceof AuthError && err.status === 429) {
      return { status: 429, body: { error: 'Terlalu banyak yang masuk bersamaan. Coba lagi sebentar lagi.' } };
    }
    return { status: 502, body: { error: 'Gagal masuk. Coba lagi sebentar lagi.' } };
  }
}
