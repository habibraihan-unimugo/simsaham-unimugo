import type { SupabaseClient } from "@supabase/supabase-js";
import { engineUrl } from "../env";
import type { Candle, FeedOrder, Portfolio, SessionInfo, SessionStatus, Snapshot, Stock, Timeframe } from "../types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "denied";

export interface MarketState {
  connection: ConnectionState;
  session: SessionInfo | null;
  stocks: Stock[];
  symbol: string | null;
  timeframe: Timeframe;
  candles: Candle[];
  /** Naik setiap kali seluruh candle diganti (bukan sekadar bertambah). */
  candleVersion: number;
  me: Portfolio | null;
  presence: { online: number; students: { id: string; name: string }[] };
  /** Waktu server dari tick terakhir. */
  lastTickAt: string | null;
  error: string | null;
}

interface TickMessage {
  type: "tick";
  runNo: number;
  seq: number;
  bucket: number;
  simTime: string;
  serverTime: string;
  newDay: boolean;
  quotes: Record<string, [number, number, number, number, number]>;
}
interface SessionMessage {
  type: "session";
  status: SessionStatus;
  speed: number;
  runNo: number;
  seq: number;
  simTime: string;
}
type ServerMessage =
  | TickMessage
  | SessionMessage
  | { type: "subscribed" }
  | { type: "presence"; online: number; students?: { id: string; name: string }[] }
  | { type: "order"; order: FeedOrder };

const PING_MS = 5_000;
const MAX_UNANSWERED = 2;
const CANDLE_PAGE = 1_000;
const WIB = 25_200;
const TF_SECONDS: Record<Timeframe, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "1d": 86_400 };

/**
 * Koneksi satu tab ke satu sesi simulasi. Kelas ini TIDAK PERNAH membuat harga; ia hanya
 * menampilkan snapshot database dan tick dari engine.
 *
 * Protokol resync (muat awal, sambung ulang, ganti saham, celah nomor tick, reset sesi):
 *   1. berlangganan dulu ke kanal sesi, lalu tampung tick yang datang di `buffer`
 *   2. ambil snapshot database yang konsisten, lengkap dengan nomor tick terakhirnya
 *   3. terapkan hanya tick tertampung yang lebih baru dari snapshot
 * Nomor urut (`seq`) membuat tick ganda dibuang dan tick hilang langsung ketahuan.
 */
export class MarketConnection {
  private state: MarketState;
  private listeners = new Set<() => void>();
  private orderListeners = new Set<(o: FeedOrder) => void>();

  private ws: WebSocket | null = null;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Ping yang belum disusul pesan apa pun dari engine. */
  private unanswered = 0;
  private stopped = true;

  /** Pesan yang tiba selagi snapshot diambil; null bila tidak sedang sinkronisasi. */
  private buffer: (TickMessage | SessionMessage)[] | null = null;
  private subscribed = false;
  /** Tidak ada lagi candle yang lebih lama dari yang sudah dimuat. */
  private historyComplete = true;
  private syncId = 0;
  private portfolioTimer: ReturnType<typeof setTimeout> | null = null;
  private portfolioId = 0;
  private unsubscribeAuth: (() => void) | null = null;

  constructor(
    private readonly supabase: SupabaseClient,
    private readonly sessionId: string,
  ) {
    this.state = {
      connection: "connecting",
      session: null,
      stocks: [],
      symbol: null,
      timeframe: "1m",
      candles: [],
      candleVersion: 0,
      me: null,
      presence: { online: 0, students: [] },
      lastTickAt: null,
      error: null,
    };
  }

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  onOrder = (fn: (o: FeedOrder) => void) => {
    this.orderListeners.add(fn);
    return () => void this.orderListeners.delete(fn);
  };

  start(): void {
    this.stopped = false;
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    const { data } = this.supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" && session) this.send({ type: "token", token: session.access_token });
    });
    this.unsubscribeAuth = () => data.subscription.unsubscribe();
    void this.resync(); // halaman tetap terisi walau engine sedang tidak bisa dihubungi
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.syncId++;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.unsubscribeAuth?.();
    for (const t of [this.reconnectTimer, this.portfolioTimer]) if (t) clearTimeout(t);
    this.reconnectTimer = this.portfolioTimer = null;
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    this.subscribed = false;
    ws?.close();
  }

  setView(symbol: string, timeframe: Timeframe): void {
    if (symbol === this.state.symbol && timeframe === this.state.timeframe) return;
    this.set({ symbol, timeframe });
    void this.resync();
  }

  /** Memuat candle yang lebih lama saat grafik digeser ke kiri. Mengembalikan jumlah yang ditambahkan. */
  async loadOlder(): Promise<number> {
    const { symbol, timeframe, candles, candleVersion, session } = this.state;
    const first = candles[0];
    if (!first || !session || this.historyComplete) return 0;
    const { data } = await this.supabase.rpc("get_candles", {
      p_session_id: this.sessionId,
      p_symbol: symbol,
      p_timeframe: timeframe,
      p_run_no: session.runNo,
      p_before: new Date(first[0] * 1000).toISOString(),
      p_limit: CANDLE_PAGE,
    });
    if (!data || this.state.candleVersion !== candleVersion) return 0;
    const older = data as Candle[];
    this.historyComplete = older.length < CANDLE_PAGE;
    if (!older.length) return 0;
    this.set({ candles: [...older, ...this.state.candles], candleVersion: candleVersion + 1 });
    return older.length;
  }

  /** Mengambil ulang portofolio; beberapa perubahan beruntun digabung menjadi satu permintaan. */
  refreshPortfolio(): void {
    if (this.portfolioTimer || this.stopped) return;
    this.portfolioTimer = setTimeout(async () => {
      this.portfolioTimer = null;
      const id = ++this.portfolioId;
      const { data } = await this.supabase.rpc("get_session_snapshot", { p_session_id: this.sessionId, p_limit: 1 });
      const snap = data as Snapshot | null;
      if (snap && id === this.portfolioId && snap.session.runNo === this.state.session?.runNo) this.set({ me: snap.me });
    }, 100);
  }

  // ------------------------------------------------------------- koneksi --

  private wake = () => {
    if (document.visibilityState === "hidden" || this.stopped || this.state.connection === "live") return;
    this.attempts = 0;
    if (this.reconnectTimer) void this.connect();
  };

  private async connect(): Promise<void> {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.stopped || this.ws) return;

    const { data } = await this.supabase.auth.getSession();
    if (this.stopped || this.ws) return;
    if (!data.session) return this.set({ connection: "denied", error: "Sesi masuk Anda berakhir. Silakan masuk kembali." });

    const ws = new WebSocket(`${engineUrl().replace(/^http/, "ws")}/ws?session=${this.sessionId}`);
    const token = data.session.access_token;
    this.ws = ws;
    this.startPing(ws);
    ws.onopen = () => ws.send(JSON.stringify({ type: "subscribe", sessionId: this.sessionId, token }));
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.unanswered = 0;
      if (e.data === "pong") return;
      this.receive(JSON.parse(e.data as string) as ServerMessage);
    };
    ws.onclose = (e) => void this.closed(ws, e.code);
  }

  private async closed(ws: WebSocket, code: number): Promise<void> {
    if (this.ws !== ws) return;
    this.ws = null;
    this.subscribed = false;
    this.stopPing();
    if (this.stopped) return;
    if (code === 4403) return this.set({ connection: "denied", error: "Anda tidak memiliki akses ke sesi ini." });
    this.set({ connection: "reconnecting" });
    if (code === 4401) await this.supabase.auth.refreshSession();
    if (this.stopped) return;
    // Jeda acak mencegah seluruh kelas menyerbu engine bersamaan setelah restart.
    const delay = Math.min(10_000, 500 * 2 ** Math.min(this.attempts++, 5)) * (0.5 + Math.random() / 2);
    this.reconnectTimer = setTimeout(() => void this.connect(), delay);
  }

  /**
   * Koneksi bisa mati tanpa kabar (laptop tidur, Wi-Fi berpindah). Cloudflare menjawab "ping"
   * tanpa membangunkan engine; dua ping tanpa balasan berarti koneksinya putus.
   */
  private startPing(ws: WebSocket): void {
    this.stopPing();
    this.unanswered = 0;
    this.pingTimer = setInterval(() => {
      if (this.ws !== ws) return;
      if (this.unanswered >= MAX_UNANSWERED) {
        ws.close();
        return void this.closed(ws, 4000);
      }
      this.unanswered++;
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, PING_MS);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private send(message: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  // -------------------------------------------------------------- pesan --

  private receive(m: ServerMessage): void {
    switch (m.type) {
      case "subscribed":
        this.subscribed = true;
        return void this.resync();
      case "tick":
      case "session":
        if (this.buffer) this.buffer.push(m);
        else this.apply(m);
        return;
      case "presence":
        return this.set({ presence: { online: m.online, students: m.students ?? [] } });
      case "order":
        if (this.state.me) this.refreshPortfolio();
        for (const fn of this.orderListeners) fn(m.order);
    }
  }

  private apply(m: TickMessage | SessionMessage): void {
    if (m.type === "tick") return this.applyTick(m);
    const { session } = this.state;
    if (!session) return;
    if (m.runNo !== session.runNo) return void this.resync();
    this.set({ session: { ...session, status: m.status, speed: m.speed } });
  }

  private applyTick(t: TickMessage): void {
    const { session, stocks, symbol, timeframe, candles } = this.state;
    if (!session) return;
    if (t.runNo === session.runNo && t.seq <= session.seq) return; // duplikat
    if (t.runNo !== session.runNo || t.seq !== session.seq + 1) return void this.resync(); // ada yang terlewat

    const quote = symbol ? t.quotes[symbol] : undefined;
    this.set({
      session: { ...session, seq: t.seq, simTime: t.simTime },
      lastTickAt: t.serverTime,
      stocks: stocks.map((s) => {
        const q = t.quotes[s.symbol];
        if (!q) return s;
        const [o, h, l, c, v] = q;
        return t.newDay
          ? { ...s, price: c, prevClose: s.price, dayOpen: o, dayHigh: h, dayLow: l, volume: v }
          : { ...s, price: c, dayHigh: Math.max(s.dayHigh, h), dayLow: Math.min(s.dayLow, l), volume: s.volume + v };
      }),
      candles: quote ? mergeCandle(candles, t.bucket, quote, TF_SECONDS[timeframe]) : candles,
    });
  }

  private async resync(): Promise<void> {
    const id = ++this.syncId;
    const { symbol, timeframe } = this.state;
    this.buffer ??= [];
    const { data, error } = await this.supabase.rpc("get_session_snapshot", {
      p_session_id: this.sessionId,
      p_symbol: symbol,
      p_timeframe: timeframe,
      p_limit: CANDLE_PAGE,
    });
    if (id !== this.syncId || this.stopped) return; // sudah digantikan resync yang lebih baru
    if (error) {
      if (error.code === "42501") return this.set({ connection: "denied", error: error.message });
      this.set({ error: "Gagal mengambil data terbaru. Mencoba lagi…" });
      setTimeout(() => id === this.syncId && !this.stopped && void this.resync(), 2_000);
      return;
    }

    const snap = data as Snapshot;
    this.portfolioId++;
    this.historyComplete = snap.candles.length < CANDLE_PAGE;
    this.set({
      session: snap.session,
      stocks: snap.stocks,
      symbol: snap.symbol,
      candles: snap.candles,
      candleVersion: this.state.candleVersion + 1,
      me: snap.me,
      lastTickAt: snap.session.lastTickAt,
      error: null,
      ...(this.subscribed ? { connection: "live" as const } : {}),
    });
    if (this.subscribed) this.attempts = 0;
    const pending = this.buffer ?? [];
    this.buffer = null;
    for (const m of pending) {
      if (m.runNo < snap.session.runNo || m.seq < snap.session.seq) continue; // sudah tercakup snapshot
      this.receive(m); // kembali masuk buffer bila pemutaran ini memicu resync baru
    }
  }

  private set(patch: Partial<MarketState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
}

/** Menggabungkan candle 1 menit dari server ke candle timeframe yang sedang ditampilkan. */
function mergeCandle(
  candles: Candle[],
  time: number,
  [o, h, l, c, v]: [number, number, number, number, number],
  seconds: number,
): Candle[] {
  const start = Math.floor((time + WIB) / seconds) * seconds - WIB;
  const last = candles[candles.length - 1];
  if (last && last[0] === start) {
    return [...candles.slice(0, -1), [start, last[1], Math.max(last[2], h), Math.min(last[3], l), c, last[5] + v]];
  }
  return [...candles, [start, o, h, l, c, v]];
}
