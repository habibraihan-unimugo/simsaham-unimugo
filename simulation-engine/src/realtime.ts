import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { VerifyToken } from './auth.js';
import type { Database } from './db.js';
import { log } from './log.js';

const HEARTBEAT_MS = 5_000;
const AUTH_TIMEOUT_MS = 10_000;
const TOKEN_GRACE_S = 60;
const MAX_BUFFERED_BYTES = 1_000_000;

const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), sessionId: z.uuid(), token: z.string().max(8_192) }),
  z.object({ type: z.literal('token'), token: z.string().max(8_192) }),
]);

interface Client {
  ws: WebSocket;
  alive: boolean;
  userId: string;
  name: string;
  role: 'lecturer' | 'student';
  sessionId: string;
  exp: number;
}

/**
 * Distribusi realtime, satu kanal per sesi ("session:{id}"). Setiap pesan di-serialisasi
 * sekali lalu byte yang sama dikirim ke semua klien, jadi isinya mustahil berbeda.
 */
export class RealtimeHub {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
  private readonly rooms = new Map<string, Set<Client>>();
  private readonly presenceTimers = new Map<string, NodeJS.Timeout>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    server: Server,
    private readonly db: Database,
    private readonly verify: VerifyToken,
    private readonly origins: string[],
    private readonly isActive: () => boolean,
  ) {
    server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
  }

  broadcast(sessionId: string, message: object): void {
    const data = JSON.stringify(message);
    for (const c of this.rooms.get(sessionId) ?? []) this.send(c, data);
  }

  /** Perubahan order: hanya untuk pemiliknya dan dosen kelas tersebut. */
  publishOrder(payload: string): void {
    const order = JSON.parse(payload) as { sessionId: string; studentId: string };
    const data = `{"type":"order","order":${payload}}`;
    for (const c of this.rooms.get(order.sessionId) ?? []) {
      if (c.role === 'lecturer' || c.userId === order.studentId) this.send(c, data);
    }
  }

  /** Memutus semua klien; mereka menyambung ulang dan melakukan resync. */
  disconnectAll(): void {
    for (const ws of this.wss.clients) ws.close(1012, 'engine restart');
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const t of this.presenceTimers.values()) clearTimeout(t);
    this.disconnectAll();
    this.wss.close();
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const reject = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return void reject('404 Not Found');
    const origin = req.headers.origin;
    if (origin && !this.origins.includes(origin)) return void reject('403 Forbidden');
    if (!this.isActive()) return void reject('503 Service Unavailable');
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
  }

  private accept(ws: WebSocket): void {
    let client: Client | null = null;
    let busy = false;
    const timeout = setTimeout(() => client ?? ws.close(4401, 'auth timeout'), AUTH_TIMEOUT_MS);

    ws.on('error', () => ws.terminate());
    ws.on('pong', () => client && (client.alive = true));
    ws.on('close', () => {
      clearTimeout(timeout);
      if (client) this.leave(client);
    });
    ws.on('message', async (raw) => {
      if (busy) return;
      busy = true;
      try {
        const msg = clientMessage.parse(JSON.parse(String(raw)));
        const identity = await this.verify(msg.token).catch(() => null);
        if (!identity) return ws.close(4401, 'token tidak valid');

        if (msg.type === 'token') {
          if (client && identity.userId === client.userId) client.exp = identity.exp;
          return;
        }
        if (client) return ws.close(4400, 'sudah berlangganan');
        const access = await this.db.sessionAccess(identity.userId, msg.sessionId);
        if (!access?.role) return ws.close(4403, 'tidak punya akses');
        if (ws.readyState !== WebSocket.OPEN) return;
        client = {
          ws,
          alive: true,
          userId: identity.userId,
          exp: identity.exp,
          name: access.name,
          role: access.role,
          sessionId: msg.sessionId,
        };
        this.join(client);
      } catch (err) {
        log.warn('pesan klien ditolak', { err: (err as Error).message.slice(0, 200) });
        ws.close(4400, 'pesan tidak valid');
      } finally {
        busy = false;
      }
    });
  }

  private join(client: Client): void {
    let room = this.rooms.get(client.sessionId);
    if (!room) this.rooms.set(client.sessionId, (room = new Set()));
    room.add(client);
    // Klien baru boleh mengambil snapshot setelah pesan ini: tick berikutnya pasti ia terima.
    this.send(client, JSON.stringify({ type: 'subscribed', serverTime: new Date().toISOString() }));
    this.presenceChanged(client.sessionId);
  }

  private leave(client: Client): void {
    const room = this.rooms.get(client.sessionId);
    room?.delete(client);
    if (room?.size === 0) this.rooms.delete(client.sessionId);
    else this.presenceChanged(client.sessionId);
  }

  private send(client: Client, data: string): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    // Klien terlalu lambat: putuskan agar resync, daripada memori engine membengkak.
    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) return client.ws.terminate();
    client.ws.send(data);
  }

  private presenceChanged(sessionId: string): void {
    if (this.presenceTimers.has(sessionId)) return;
    this.presenceTimers.set(
      sessionId,
      setTimeout(() => {
        this.presenceTimers.delete(sessionId);
        const room = [...(this.rooms.get(sessionId) ?? [])];
        const students = new Map(room.filter((c) => c.role === 'student').map((c) => [c.userId, c.name]));
        const forStudents = JSON.stringify({ type: 'presence', online: students.size });
        const forLecturer = JSON.stringify({
          type: 'presence',
          online: students.size,
          students: [...students].map(([id, name]) => ({ id, name })),
        });
        for (const c of room) this.send(c, c.role === 'lecturer' ? forLecturer : forStudents);
      }, 250),
    );
  }

  private beat(): void {
    const now = Date.now();
    const data = JSON.stringify({ type: 'heartbeat', serverTime: new Date(now).toISOString() });
    for (const room of this.rooms.values()) {
      for (const c of room) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        if (now / 1000 > c.exp + TOKEN_GRACE_S) {
          c.ws.close(4401, 'token kedaluwarsa');
          continue;
        }
        c.alive = false;
        c.ws.ping();
        this.send(c, data); // ping tidak terlihat oleh JavaScript di browser, pesan ini terlihat
      }
    }
  }
}
