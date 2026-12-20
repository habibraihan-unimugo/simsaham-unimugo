import type { Portfolio, Stock } from "./types";

/** Hanya untuk pratinjau di layar. Perhitungan yang berlaku dilakukan database. */
export const INITIAL_CASH = 100_000_000;
export const SHARES_PER_LOT = 100;
export const BUY_FEE = 0.0015;
export const SELL_FEE = 0.0025;

export const tickSize = (p: number) => (p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25);

export function stepPrice(price: number, direction: 1 | -1): number {
  const size = direction === 1 ? tickSize(price) : tickSize(price - 1);
  const snapped = direction === 1 ? Math.floor(price / size) * size : Math.ceil(price / size) * size;
  return Math.max(50, snapped + direction * size);
}

export function valuePortfolio(me: Portfolio, stocks: Stock[]) {
  const price = new Map(stocks.map((s) => [s.symbol, s.price]));
  const positions = me.holdings.map((h) => {
    const last = price.get(h.symbol) ?? 0;
    const value = h.lots * SHARES_PER_LOT * last;
    const pnl = value - h.totalCost;
    return { ...h, last, value, pnl, pnlPct: h.totalCost > 0 ? (pnl / h.totalCost) * 100 : 0 };
  });
  const stockValue = positions.reduce((n, p) => n + p.value, 0);
  const equity = me.cash + stockValue;
  return {
    positions,
    equity,
    unrealized: positions.reduce((n, p) => n + p.pnl, 0),
    available: me.cash - me.reservedCash,
    returnPct: (equity / INITIAL_CASH - 1) * 100,
  };
}
