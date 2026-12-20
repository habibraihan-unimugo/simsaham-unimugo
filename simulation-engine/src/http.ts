import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { VerifyToken } from './auth.js';
import type { Config } from './config.js';
import { EngineError } from './db.js';
import type { Engine } from './engine.js';
import { log } from './log.js';

const command = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['START', 'RESUME', 'PAUSE', 'STEP', 'END', 'ARCHIVE']) }),
  z.object({ action: z.literal('SET_SPEED'), speed: z.union([1, 2, 5, 10, 20].map((n) => z.literal(n))) }),
  z.object({ action: z.literal('RESET'), clearHistory: z.boolean().default(false) }),
]);

const CONTROL_PATH = /^\/sessions\/([0-9a-f-]{36})\/control$/;

/** REST API engine: GET /health dan POST /sessions/:id/control (khusus dosen pemilik kelas). */
export function createHttpServer(
  config: Config,
  getEngine: () => Engine,
  verify: VerifyToken,
  isActive: () => boolean,
): Server {
  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof EngineError) return json(res, err.status, { error: err.message });
      if (err instanceof z.ZodError || err instanceof SyntaxError) return json(res, 400, { error: 'Perintah tidak valid' });
      log.error('permintaan gagal', { path: req.url, err });
      json(res, 500, { error: 'Kesalahan internal pada mesin simulasi' });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (origin && config.WEB_ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();

    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (req.method === 'GET' && path === '/health') {
      return json(res, 200, { ok: true, role: isActive() ? 'active' : 'standby', serverTime: new Date().toISOString() });
    }

    const match = CONTROL_PATH.exec(path);
    if (req.method !== 'POST' || !match) throw new EngineError('Tidak ditemukan', 404);

    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const identity = token ? await verify(token).catch(() => null) : null;
    if (!identity) throw new EngineError('Anda harus masuk terlebih dahulu', 401);
    if (!isActive()) throw new EngineError('Mesin simulasi sedang memulai, coba lagi', 503);

    const body = command.parse(JSON.parse(await readBody(req)));
    // Kepemilikan kelas diperiksa di database, di transaksi yang sama dengan perubahannya.
    const result = await getEngine().control(match[1]!, identity.userId, body.action, {
      speed: body.action === 'SET_SPEED' ? body.speed : undefined,
      clearHistory: body.action === 'RESET' ? body.clearHistory : undefined,
    });
    json(res, 200, result);
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4_096) throw new EngineError('Permintaan terlalu besar', 413);
  }
  return body;
}
