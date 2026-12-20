import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';
import type { ControlAction, SessionState } from '../../simulation-engine/src/db.js';
import { isNewDay, nextBucket, TICK_SIM_MS } from '../../simulation-engine/src/market/clock.js';
import { generateTick } from '../../simulation-engine/src/market/generator.js';
import type { SessionMessage, TickMessage } from '../../simulation-engine/src/session-runner.js';
import { EngineDb, EngineError, verifyToken, type Env, type OrderEvent } from './supabase.js';

const MAX_BACKOFF_MS = 30_000;
const AUTH_TIMEOUT_MS = 10_000;
const TOKEN_GRACE_S = 60;
const SAMPLE_LIMIT = 2_000;

export type Command = { action: ControlAction | 'STEP'; speed?: number; clearHistory?: boolean };
export type ControlReply = { status: number; body: object };

const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), sessionId: z.uuid(), token: z.string().max(8_192) }),
  z.object({ type: z.literal('token'), token: z.string().max(8_192) }),
]);

/** Melekat pada WebSocket, sehingga tetap ada setelah objek ditidurkan lalu dibangunkan. */
interface Attachment {
  since: number;
  userId?: string;
  name?: string;
  role?: 'lecturer' | 'student';
  exp?: number;
}

/**
 * Satu Durable Object untuk satu sesi. Cloudflare menjamin hanya ada satu objek per nama
 * di seluruh dunia, dan commit_tick() tetap menolak nomor tick yang tidak berurutan.
 *
 * Loop berjalan di dalam alarm, bukan setTimeout yang berantai: alarm tersimpan di disk,
 * jadi pasar berjalan walau tidak ada browser yang terhubung dan lanjut sendiri setelah
 * objek dipindah atau dimatikan Cloudflare.
 */
export class SessionObject extends DurableObject<Env> {
  private readonly db: EngineDb;
  private readonly baseTickMs: number;
  private readonly ticksPerAlarm: number;

  private state: SessionState | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextAt = 0;
  private failures = 0;
  private looping = false;
  private wake: (() => void) | null = null;

  private readonly clients = new Map<WebSocket, Required<Attachment>>();
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;

  private samples = { since: Date.now(), commitMs: [] as number[], lateMs: [] as number[], failures: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = new EngineDb(env);
    this.baseTickMs = Number(env.BASE_TICK_MS);
    this.ticksPerAlarm = Number(env.TICKS_PER_ALARM);
    for (const ws of ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.userId) this.clients.set(ws, a as Required<Attachment>);
    }
    // Dijawab Cloudflare tanpa membangunkan objek, jadi tidak memakan kuota waktu aktif.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ------------------------------------------------------------ perintah dosen --

  async control(sessionId: string, actor: string, command: Command): Promise<ControlReply> {
    try {
      return { status: 200, body: await this.exclusive(() => this.applyCommand(sessionId, actor, command)) };
    } catch (err) {
      if (err instanceof EngineError) return { status: err.status, body: { error: err.message } };
      console.error('perintah gagal', sessionId, command.action, String(err));
      return { status: 500, body: { error: 'Kesalahan internal pada mesin simulasi' } };
    }
  }

  private async applyCommand(sessionId: string, actor: string, { action, speed, clearHistory }: Command) {
    await this.ctx.storage.put('sessionId', sessionId);
    // Selalu mulai dari state tersimpan, bukan dari ingatan proses.
    if (action === 'STEP') {
      this.state = await this.db.loadSession(sessionId);
      await this.tick(this.state, actor);
    } else {
      const orders = await this.db.control(sessionId, actor, action, speed, clearHistory);
      this.state = await this.db.loadSession(sessionId);
      this.failures = 0;
      this.samples = { since: Date.now(), commitMs: [], lateMs: [], failures: 0 };
      this.announce();
      this.publishOrders(orders);
    }
    const s = this.state;
    if (s.status === 'RUNNING') {
      this.nextAt = Date.now() + this.interval(s);
      if (!this.looping) await this.ctx.storage.setAlarm(this.nextAt);
    }
    this.wake?.(); // loop yang sedang menunggu langsung mengikuti status dan kecepatan baru
    return { status: s.status, speed: s.speed, seq: s.seq, runNo: s.runNo };
  }

  // ---------------------------------------------------------------- game loop --

  override async alarm(): Promise<void> {
    this.looping = true;
    let gone = false;
    try {
      const sessionId = await this.ctx.storage.get<string>('sessionId');
      if (!sessionId) return void (gone = true);
      this.sweep();
      if (!this.state) {
        // Objek baru saja hidup kembali di tengah sesi.
        await this.exclusive(async () => {
          this.state ??= await this.db.loadSession(sessionId);
        });
        if (this.state!.status === 'RUNNING') await this.db.markRecovered(sessionId);
      }
      for (let left = this.ticksPerAlarm; left > 0 && this.state!.status === 'RUNNING'; ) {
        await this.sleepUntil(this.nextAt);
        if (await this.exclusive(() => this.scheduledTick())) left--;
      }
      this.failures = 0;
    } catch (err) {
      if (err instanceof EngineError && err.status === 404) return void (gone = true); // sesinya sudah dihapus
      // Commit yang gagal bisa saja sudah tersimpan, jadi state dimuat ulang, bukan ditebak.
      this.state = null;
      this.failures++;
      this.samples.failures++;
      this.nextAt = Date.now() + Math.min(MAX_BACKOFF_MS, 250 * 2 ** Math.min(this.failures - 1, 7));
      console.error('tick gagal', this.failures, String(err));
    } finally {
      this.looping = false;
      if (!gone && (!this.state || this.state.status === 'RUNNING')) {
        await this.ctx.storage.setAlarm(Math.max(this.nextAt, Date.now()));
      }
    }
  }

  /** Mengembalikan false bila jadwalnya berubah selagi menunggu. */
  private async scheduledTick(): Promise<boolean> {
    const s = this.state;
    if (s?.status !== 'RUNNING' || Date.now() < this.nextAt - 1) return false;
    const late = Date.now() - this.nextAt;
    await this.tick(s, null);
    if (this.nextAt > 0) push(this.samples.lateMs, late);
    // Jadwal tetap agar tidak melar. Bila tertinggal, tick yang terlewat tidak dikejar
    // beruntun; pasar hanya melambat sesaat.
    this.nextAt = Math.max(this.nextAt + this.interval(s), Date.now());
    return true;
  }

  private async tick(s: SessionState, stepActor: string | null): Promise<void> {
    const simTime = Date.parse(s.simTime);
    const bucket = nextBucket(simTime);
    const newSimTime = bucket + TICK_SIM_MS;
    const seq = s.seq + 1;
    const { ticks, latent } = generateTick({
      seed: s.seed,
      seq,
      bucket,
      newDay: isNewDay(bucket, simTime),
      stocks: s.stocks,
      latent: s.latent,
    });

    const started = Date.now();
    const result = await this.db.commitTick({
      sessionId: s.id,
      runNo: s.runNo,
      seq,
      bucket,
      newSimTime,
      ticks,
      latent,
      stepActor,
    });
    push(this.samples.commitMs, Date.now() - started);

    // State maju dan siaran dikirim hanya SETELAH tick tersimpan di database.
    const simIso = new Date(newSimTime).toISOString();
    this.state = {
      ...s,
      seq,
      simTime: simIso,
      latent,
      status: result.status,
      stocks: s.stocks.map((k, i) => ({ ...k, price: ticks[i]!.c, prevClose: result.newDay ? k.price : k.prevClose })),
    };
    this.broadcast({
      type: 'tick',
      runNo: s.runNo,
      seq,
      bucket: bucket / 1000,
      simTime: simIso,
      serverTime: result.serverTime,
      newDay: result.newDay,
      quotes: Object.fromEntries(ticks.map((t) => [t.s, [t.o, t.h, t.l, t.c, t.v]])),
    });
    this.publishOrders(result.orders);
    if (result.status !== s.status) this.announce();
  }

  private interval(s: SessionState): number {
    return this.baseTickMs / s.speed;
  }

  private async sleepUntil(at: number): Promise<void> {
    const ms = at - Date.now();
    if (ms <= 0) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    this.wake = null;
  }

  /** Tick dan perintah dosen tidak pernah berjalan bersamaan. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  // ---------------------------------------------------------------- WebSocket --

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ since: Date.now() } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    try {
      if (typeof raw !== 'string' || raw.length > 16_384) return ws.close(4400, 'pesan tidak valid');
      const msg = clientMessage.parse(JSON.parse(raw));
      const identity = await verifyToken(this.env, msg.token).catch(() => null);
      if (!identity) return ws.close(4401, 'token tidak valid');

      const known = this.clients.get(ws);
      if (msg.type === 'token') {
        if (known && identity.userId === known.userId) this.remember(ws, { ...known, exp: identity.exp });
        return;
      }
      if (known) return ws.close(4400, 'sudah berlangganan');
      if (this.env.SESSION.idFromName(msg.sessionId).toString() !== this.ctx.id.toString()) {
        return ws.close(4400, 'sesi tidak cocok');
      }
      const access = await this.db.sessionAccess(identity.userId, msg.sessionId);
      if (!access?.role) return ws.close(4403, 'tidak punya akses');
      if (ws.readyState !== WebSocket.OPEN) return;
      this.remember(ws, { since: Date.now(), userId: identity.userId, name: access.name, role: access.role, exp: identity.exp });
      // Klien baru boleh mengambil snapshot setelah pesan ini: tick berikutnya pasti ia terima.
      ws.send(JSON.stringify({ type: 'subscribed', serverTime: new Date().toISOString() }));
      this.presenceChanged();
    } catch (err) {
      console.warn('pesan klien ditolak', String(err).slice(0, 200));
      ws.close(4400, 'pesan tidak valid');
    }
  }

  override webSocketClose(ws: WebSocket): void {
    if (this.clients.delete(ws)) this.presenceChanged();
  }

  override webSocketError(ws: WebSocket): void {
    this.webSocketClose(ws);
  }

  private remember(ws: WebSocket, a: Required<Attachment>): void {
    this.clients.set(ws, a);
    ws.serializeAttachment(a);
  }

  private broadcast(message: TickMessage | SessionMessage): void {
    const data = JSON.stringify(message); // sekali saja, jadi semua klien menerima teks yang sama
    for (const ws of this.clients.keys()) this.send(ws, data);
  }

  /** Perubahan order: hanya untuk pemiliknya dan dosen. Order putaran lama dilewati. */
  private publishOrders(orders: OrderEvent[]): void {
    for (const order of orders) {
      if (order.runNo !== this.state!.runNo) continue;
      const data = JSON.stringify({ type: 'order', order });
      for (const [ws, c] of this.clients) if (c.role === 'lecturer' || c.userId === order.studentId) this.send(ws, data);
    }
  }

  private send(ws: WebSocket, data: string): void {
    try {
      ws.send(data);
    } catch {
      this.webSocketClose(ws);
    }
  }

  private announce(): void {
    const { status, speed, runNo, seq, simTime } = this.state!;
    this.broadcast({ type: 'session', status, speed, runNo, seq, simTime, serverTime: new Date().toISOString() });
  }

  private presenceChanged(): void {
    this.presenceTimer ??= setTimeout(() => {
      this.presenceTimer = null;
      const students = new Map([...this.clients.values()].filter((c) => c.role === 'student').map((c) => [c.userId, c.name]));
      const forStudents = JSON.stringify({ type: 'presence', online: students.size });
      const forLecturer = JSON.stringify({
        type: 'presence',
        online: students.size,
        students: [...students].map(([id, name]) => ({ id, name })),
      });
      for (const [ws, c] of this.clients) this.send(ws, c.role === 'lecturer' ? forLecturer : forStudents);
    }, 250);
  }

  /** Menutup koneksi yang tidak kunjung masuk atau yang tokennya kedaluwarsa. */
  private sweep(): void {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const known = this.clients.get(ws);
      if (known) {
        if (now / 1000 > known.exp + TOKEN_GRACE_S) ws.close(4401, 'token kedaluwarsa');
      } else if (now - ((ws.deserializeAttachment() as Attachment | null)?.since ?? 0) > AUTH_TIMEOUT_MS) {
        ws.close(4401, 'auth timeout');
      }
    }
  }

  // ---------------------------------------------------------------- pengukuran --

  /** Angka sejak perintah terakhir. Hanya untuk dosen pemilik sesi. */
  async stats(sessionId: string, userId: string): Promise<ControlReply> {
    const access = await this.db.sessionAccess(userId, sessionId);
    if (access?.role !== 'lecturer') return { status: 403, body: { error: 'Khusus dosen pemilik kelas' } };
    const trace = await fetch('https://www.cloudflare.com/cdn-cgi/trace').then((r) => r.text()).catch(() => '');
    const { since, commitMs, lateMs, failures } = this.samples;
    return {
      status: 200,
      body: {
        colo: /^colo=(.+)$/m.exec(trace)?.[1] ?? null,
        seconds: (Date.now() - since) / 1000,
        ticks: commitMs.length,
        failures,
        commitMs: summary(commitMs),
        lateMs: summary(lateMs),
        clients: this.clients.size,
        seq: this.state?.seq ?? null,
        status: this.state?.status ?? null,
      },
    };
  }
}

function push(list: number[], value: number): void {
  if (list.length < SAMPLE_LIMIT) list.push(value);
}

function summary(values: number[]) {
  if (!values.length) return null;
  const v = values.toSorted((a, b) => a - b);
  const at = (q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))]!;
  return { p50: at(0.5), p95: at(0.95), max: v[v.length - 1]! };
}
