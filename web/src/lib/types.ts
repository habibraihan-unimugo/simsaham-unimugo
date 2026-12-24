export type Role = "lecturer" | "student";
export type SessionStatus = "IDLE" | "RUNNING" | "PAUSED" | "ENDED" | "ARCHIVED";
export type Side = "BUY" | "SELL";
export type OrderType = "MARKET" | "LIMIT" | "STOP_LOSS" | "TAKE_PROFIT";
export type OrderStatus = "PENDING" | "FILLED" | "CANCELLED" | "REJECTED";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "1d";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
}

export interface SessionInfo {
  id: string;
  classId: string;
  name: string;
  status: SessionStatus;
  speed: number;
  simTime: string;
  simStart: string;
  simEnd: string;
  tradingDays: number;
  runNo: number;
  seq: number;
  lastTickAt: string | null;
}

export const CATEGORIES = ["LQ45", "KOMPAS100", "Non-LQ45", "Pemantauan Khusus"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
  category: Category;
  /** Harga awal sesi; dasar Indeks simulasi. */
  initial: number;
  price: number;
  prevClose: number;
  dayOpen: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
}

/** [epoch detik, open, high, low, close, volume pasar] */
export type Candle = [number, number, number, number, number, number];

export interface Holding {
  symbol: string;
  lots: number;
  reservedLots: number;
  avgPrice: number;
  totalCost: number;
}

export interface Order {
  id: string;
  runNo: number;
  symbol: string;
  side: Side;
  type: OrderType;
  priceTarget: number | null;
  lotQuantity: number;
  filledLots: number;
  status: OrderStatus;
  reason: string | null;
  fee: number;
  realizedPnl: number | null;
  executedPrice: number | null;
  executedSimTime: string | null;
  executedAt: string | null;
  createdAt: string;
}

export interface FeedOrder extends Order {
  studentId: string;
  studentName: string;
}

export interface Portfolio {
  cash: number;
  reservedCash: number;
  realizedPnl: number;
  holdings: Holding[];
  orders: Order[];
}

export interface Snapshot {
  serverTime: string;
  session: SessionInfo;
  stocks: Stock[];
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  me: Portfolio | null;
}

export interface LeaderboardRow {
  rank: number;
  studentId: string;
  name: string;
  email: string;
  cash: number;
  stockValue: number;
  equity: number;
  unrealizedPnl: number;
  realizedPnl: number;
  returnPct: number;
  trades: number;
}

export interface AuditRow {
  id: number;
  actor_name: string;
  action: string;
  payload_json: Record<string, unknown>;
  created_at: string;
}
