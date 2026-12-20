import { z } from 'zod';
import { loginWithNim } from './login.js';
import { verifyToken, type Env } from './supabase.js';

export { SessionObject } from './session.js';

const command = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['START', 'RESUME', 'PAUSE', 'STEP', 'END', 'ARCHIVE']) }),
  z.object({ action: z.literal('SET_SPEED'), speed: z.union([1, 2, 5, 10, 20].map((n) => z.literal(n))) }),
  z.object({ action: z.literal('RESET'), clearHistory: z.boolean().default(false) }),
]);

const nimLogin = z.object({ nim: z.string().trim().regex(/^[0-9A-Za-z][0-9A-Za-z.-]{2,29}$/) });

const SESSION_PATH = /^\/sessions\/([0-9a-f-]{36})\/(control|stats)$/;

/**
 * Pintu depan engine. Web disajikan Cloudflare langsung dari berkas statis; hanya alamat di
 * `run_worker_first` (wrangler.jsonc) yang menjalankan kode ini.
 * Alamat WebSocket memuat sesinya (/ws?session=<id>) agar bisa diteruskan ke objek yang tepat.
 */
export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    const allowed = !origin || origin === url.origin || (env.WEB_ORIGINS ?? '').split(',').some((o) => o.trim().replace(/\/+$/, '') === origin);
    const cors: Record<string, string> = { Vary: 'Origin' };
    if (origin && allowed) {
      cors['Access-Control-Allow-Origin'] = origin;
      cors['Access-Control-Allow-Headers'] = 'authorization, content-type';
      cors['Access-Control-Allow-Methods'] = 'GET, POST';
      cors['Access-Control-Max-Age'] = '600';
    }
    const json = (status: number, body: object) => Response.json(body, { status, headers: cors });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, serverTime: new Date().toISOString() });

    // Lokasi objek ditentukan saat pertama kali dibuat: sedekat mungkin dengan database di Singapura.
    const session = (id: string) => env.SESSION.get(env.SESSION.idFromName(id), { locationHint: 'apac-se' as DurableObjectLocationHint });

    if (url.pathname === '/ws') {
      const id = z.uuid().safeParse(url.searchParams.get('session'));
      if (!allowed) return json(403, { error: 'Asal tidak diizinkan' });
      if (!id.success) return json(400, { error: 'Sesi tidak valid' });
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json(426, { error: 'Perlu WebSocket' });
      return session(id.data).fetch(req);
    }

    if (req.method === 'POST' && url.pathname === '/auth/nim') {
      const body = nimLogin.safeParse(await req.json().catch(() => null));
      if (!allowed) return json(403, { error: 'Asal tidak diizinkan' });
      if (!body.success) return json(400, { error: 'NIM berisi 3 sampai 30 huruf atau angka, tanpa spasi.' });
      const reply = await loginWithNim(env, body.data.nim);
      return json(reply.status, reply.body);
    }

    const match = SESSION_PATH.exec(url.pathname);
    if (!match || req.method !== (match[2] === 'control' ? 'POST' : 'GET')) return json(404, { error: 'Tidak ditemukan' });
    const sessionId = match[1]!;

    const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
    const identity = token ? await verifyToken(env, token).catch(() => null) : null;
    if (!identity) return json(401, { error: 'Anda harus masuk terlebih dahulu' });

    if (match[2] === 'stats') {
      const reply = await session(sessionId).stats(sessionId, identity.userId);
      return json(reply.status, reply.body);
    }
    const body = command.safeParse(await req.json().catch(() => null));
    if (!body.success) return json(400, { error: 'Perintah tidak valid' });
    const reply = await session(sessionId).control(sessionId, identity.userId, body.data);
    return json(reply.status, reply.body);
  },
} satisfies ExportedHandler<Env>;
