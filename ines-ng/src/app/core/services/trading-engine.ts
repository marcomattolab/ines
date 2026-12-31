/**
 * Pure paper-trading engine: portfolio state, market/limit orders, metrics.
 * All orders are simulated — nothing is sent to a broker or exchange.
 */
import { assetBySymbol } from './market-engine';

export const FEE_RATE = 0.001;
export const STARTING_CASH = 100000;
const EPS = 1e-9;

export type OrderSide = 'buy' | 'sell';

export type OrderError =
  | 'invalid_qty'
  | 'invalid_price'
  | 'invalid_amount'
  | 'insufficient_funds'
  | 'insufficient_qty';

export interface Position {
  qty: number;
  /** Average entry price including buy fees. */
  avgPrice: number;
}

export interface Trade {
  id: string;
  ts: number;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  fee: number;
  /** Cash flow magnitude: amount + fee for buys, amount - fee for sells. */
  total: number;
  realizedPnl?: number;
}

export interface LimitOrder {
  id: string;
  ts: number;
  symbol: string;
  side: OrderSide;
  qty: number;
  limitPrice: number;
}

export interface TradingState {
  initialCash: number;
  cash: number;
  realizedPnl: number;
  positions: Record<string, Position>;
  /** Newest first. */
  trades: Trade[];
  orders: LimitOrder[];
}

export type OrderResult =
  | { ok: true; state: TradingState; trade: Trade }
  | { ok: false; error: OrderError };

export type LimitResult =
  | { ok: true; state: TradingState; order: LimitOrder }
  | { ok: false; error: OrderError };

export type DepositResult = { ok: true; state: TradingState } | { ok: false; error: OrderError };

export interface LimitSyncResult {
  state: TradingState;
  fills: { order: LimitOrder; trade: Trade }[];
  cancelled: LimitOrder[];
}

export interface QuotePrice {
  price: number;
  prevClose?: number;
}

export interface PositionRow {
  symbol: string;
  qty: number;
  avgPrice: number;
  price: number;
  value: number;
  pnl: number;
  pnlPct: number;
  /** Portfolio weight of this position (% of equity). */
  weightPct: number;
  /** Today's P&L in currency. */
  dayPnl: number;
  /** Today's percent change of the position. */
  dayChangePct: number;
}

export interface PortfolioMetrics {
  equity: number;
  cash: number;
  invested: number;
  totalPnl: number;
  totalPnlPct: number;
  dayPnl: number;
  dayPnlPct: number;
  realizedPnl: number;
  unrealizedPnl: number;
  positions: PositionRow[];
}

/** Generic empty seed: virtual starting cash, no positions. */
export function createInitialState(initialCash = STARTING_CASH): TradingState {
  return {
    initialCash,
    cash: initialCash,
    realizedPnl: 0,
    positions: {},
    trades: [],
    orders: [],
  };
}

/** State used by Reset: generic empty seed (no personal data in the source). */
export function createSeedState(): TradingState {
  return createInitialState();
}

let idCounter = 0;
function makeId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

function isFinitePositive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/** Validates/sanitizes state loaded from localStorage. */
export function normalizeState(raw: unknown): TradingState {
  if (!raw || typeof raw !== 'object') return createSeedState();
  const seed = createSeedState();
  const r = raw as Partial<TradingState>;
  const initialCash = isFinitePositive(r.initialCash) ? r.initialCash : seed.initialCash;
  const cash =
    typeof r.cash === 'number' && Number.isFinite(r.cash) && r.cash >= 0 ? r.cash : seed.cash;
  const realizedPnl =
    typeof r.realizedPnl === 'number' && Number.isFinite(r.realizedPnl) ? r.realizedPnl : 0;

  const positions: Record<string, Position> = {};
  if (r.positions && typeof r.positions === 'object') {
    for (const [symbol, pos] of Object.entries(r.positions)) {
      if (pos && isFinitePositive(pos.qty) && isFinitePositive(pos.avgPrice)) {
        positions[symbol] = { qty: pos.qty, avgPrice: pos.avgPrice };
      }
    }
  }

  const trades = Array.isArray(r.trades)
    ? r.trades.filter(
        (t): t is Trade =>
          !!t &&
          typeof t.id === 'string' &&
          typeof t.symbol === 'string' &&
          (t.side === 'buy' || t.side === 'sell') &&
          isFinitePositive(t.qty) &&
          isFinitePositive(t.price) &&
          typeof t.ts === 'number',
      )
    : [];

  const orders = Array.isArray(r.orders)
    ? r.orders.filter(
        (o): o is LimitOrder =>
          !!o &&
          typeof o.id === 'string' &&
          typeof o.symbol === 'string' &&
          (o.side === 'buy' || o.side === 'sell') &&
          isFinitePositive(o.qty) &&
          isFinitePositive(o.limitPrice) &&
          typeof o.ts === 'number',
      )
    : [];

  return { initialCash, cash, realizedPnl, positions, trades, orders };
}

export function maxBuyQty(cash: number, price: number): number {
  if (!Number.isFinite(cash) || !Number.isFinite(price) || cash <= 0 || price <= 0) return 0;
  return cash / (price * (1 + FEE_RATE));
}

/** Executes a simulated market order at the given price. */
export function executeMarketOrder(
  state: TradingState,
  req: {
    symbol: string;
    side: OrderSide;
    qty: number;
    price: number;
    ts?: number;
    id?: string;
  },
): OrderResult {
  const { symbol, side, price } = req;
  const qty = req.qty;
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'invalid_qty' };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'invalid_price' };
  const ts = req.ts ?? Date.now();

  if (side === 'buy') {
    const amount = qty * price;
    const fee = amount * FEE_RATE;
    const total = amount + fee;
    if (total > state.cash + EPS) return { ok: false, error: 'insufficient_funds' };

    const existing = state.positions[symbol];
    const oldQty = existing?.qty ?? 0;
    const oldAvg = existing?.avgPrice ?? 0;
    const newQty = oldQty + qty;
    const newAvg = (oldQty * oldAvg + total) / newQty;
    const positions = { ...state.positions, [symbol]: { qty: newQty, avgPrice: newAvg } };
    const trade: Trade = {
      id: req.id ?? makeId('t'),
      ts,
      symbol,
      side: 'buy',
      qty,
      price,
      fee,
      total,
    };
    return {
      ok: true,
      trade,
      state: { ...state, cash: state.cash - total, positions, trades: [trade, ...state.trades] },
    };
  }

  const pos = state.positions[symbol];
  if (!pos || pos.qty + EPS < qty) return { ok: false, error: 'insufficient_qty' };

  const soldQty = Math.min(qty, pos.qty);
  const amount = soldQty * price;
  const fee = amount * FEE_RATE;
  const total = amount - fee;
  const realized = total - soldQty * pos.avgPrice;
  const remaining = pos.qty - soldQty;
  const positions = { ...state.positions };
  if (remaining > EPS) {
    positions[symbol] = { qty: remaining, avgPrice: pos.avgPrice };
  } else {
    delete positions[symbol];
  }
  const trade: Trade = {
    id: req.id ?? makeId('t'),
    ts,
    symbol,
    side: 'sell',
    qty: soldQty,
    price,
    fee,
    total,
    realizedPnl: realized,
  };
  return {
    ok: true,
    trade,
    state: {
      ...state,
      cash: state.cash + total,
      realizedPnl: state.realizedPnl + realized,
      positions,
      trades: [trade, ...state.trades],
    },
  };
}

/** Places a resting limit order (executed later by processLimitOrders). */
export function placeLimitOrder(
  state: TradingState,
  req: {
    symbol: string;
    side: OrderSide;
    qty: number;
    limitPrice: number;
    ts?: number;
    id?: string;
  },
): LimitResult {
  const { symbol, side, limitPrice } = req;
  const qty = req.qty;
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'invalid_qty' };
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) return { ok: false, error: 'invalid_price' };

  if (side === 'buy' && qty * limitPrice * (1 + FEE_RATE) > state.cash + EPS) {
    return { ok: false, error: 'insufficient_funds' };
  }
  if (side === 'sell' && (state.positions[symbol]?.qty ?? 0) + EPS < qty) {
    return { ok: false, error: 'insufficient_qty' };
  }

  const order: LimitOrder = {
    id: req.id ?? makeId('o'),
    ts: req.ts ?? Date.now(),
    symbol,
    side,
    qty,
    limitPrice,
  };
  return { ok: true, order, state: { ...state, orders: [order, ...state.orders] } };
}

/**
 * Deposits virtual cash into the paper account. The amount is added to both
 * cash and initial capital so total P&L is unaffected by the deposit.
 */
export function depositCash(state: TradingState, amount: number): DepositResult {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'invalid_amount' };
  }
  return {
    ok: true,
    state: {
      ...state,
      cash: state.cash + amount,
      initialCash: state.initialCash + amount,
    },
  };
}

/** Cancels a resting limit order by id. */
export function cancelLimitOrder(state: TradingState, id: string): TradingState {
  if (!state.orders.some((o) => o.id === id)) return state;
  return { ...state, orders: state.orders.filter((o) => o.id !== id) };
}

// ── Local portfolio import/export (kept entirely in the browser) ──────────────

export interface PortfolioImport {
  positions: Record<string, Position>;
  cash: number;
}

export type PortfolioImportError =
  | 'empty'
  | 'invalid_format'
  | 'unknown_symbol'
  | 'invalid_qty'
  | 'invalid_price'
  | 'invalid_cash';

export type PortfolioParseResult =
  | { ok: true; data: PortfolioImport }
  | { ok: false; error: PortfolioImportError; detail?: string };

function parseImportNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : null;
}

export function parsePortfolioImport(text: string): PortfolioParseResult {
  const raw = (text ?? '').trim();
  if (!raw) return { ok: false, error: 'empty' };

  const addRow = (
    positions: Record<string, Position>,
    symbolRaw: string,
    qty: number,
    avgPrice: number,
  ): PortfolioParseResult | null => {
    const symbol = symbolRaw.trim().toUpperCase();
    if (!symbol || !assetBySymbol(symbol)) {
      return { ok: false, error: 'unknown_symbol', detail: symbol || '?' };
    }
    if (!Number.isFinite(qty) || qty <= 0)
      return { ok: false, error: 'invalid_qty', detail: symbol };
    if (!Number.isFinite(avgPrice) || avgPrice <= 0) {
      return { ok: false, error: 'invalid_price', detail: symbol };
    }
    const existing = positions[symbol];
    if (existing) {
      const totalQty = existing.qty + qty;
      positions[symbol] = {
        qty: totalQty,
        avgPrice: (existing.qty * existing.avgPrice + qty * avgPrice) / totalQty,
      };
    } else {
      positions[symbol] = { qty, avgPrice };
    }
    return null;
  };

  const parseCash = (value: unknown): { ok: true; cash: number } | { ok: false } => {
    if (value === undefined || value === null || value === '') return { ok: true, cash: 0 };
    const n = parseImportNumber(value);
    if (n === null || n < 0) return { ok: false };
    return { ok: true, cash: n };
  };

  // 1) Try JSON first.
  if (raw.startsWith('{') || raw.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'invalid_format' };
    }
    const positions: Record<string, Position> = {};
    const pushRows = (rows: unknown): PortfolioParseResult | null => {
      if (!Array.isArray(rows)) return { ok: false, error: 'invalid_format' };
      for (const row of rows) {
        if (!row || typeof row !== 'object') {
          return { ok: false, error: 'invalid_format' };
        }
        const r = row as Record<string, unknown>;
        const symbol =
          typeof r['symbol'] === 'string'
            ? r['symbol']
            : typeof r['ticker'] === 'string'
              ? r['ticker']
              : '';
        if (!symbol.trim() || !assetBySymbol(symbol.trim().toUpperCase())) {
          return { ok: false, error: 'unknown_symbol', detail: symbol.trim().toUpperCase() || '?' };
        }
        const qty = parseImportNumber(r['qty'] ?? r['quantity']);
        const avgPrice = parseImportNumber(r['avgPrice'] ?? r['averagePrice'] ?? r['price']);
        if (qty === null) return { ok: false, error: 'invalid_qty', detail: symbol };
        if (avgPrice === null) return { ok: false, error: 'invalid_price', detail: symbol };
        const err = addRow(positions, symbol, qty, avgPrice);
        if (err) return err;
      }
      return null;
    };

    if (Array.isArray(parsed)) {
      const err = pushRows(parsed);
      if (err) return err;
      return { ok: true, data: { positions, cash: 0 } };
    }
    if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'invalid_format' };
    const obj = parsed as Record<string, unknown>;
    const cashParsed = parseCash(obj['cash']);
    if (!cashParsed.ok) return { ok: false, error: 'invalid_cash' };

    if (Array.isArray(obj['positions'])) {
      const err = pushRows(obj['positions']);
      if (err) return err;
      return { ok: true, data: { positions, cash: cashParsed.cash } };
    }
    if (obj['positions'] && typeof obj['positions'] === 'object') {
      for (const [symbol, value] of Object.entries(obj['positions'] as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') return { ok: false, error: 'invalid_format' };
        const v = value as Record<string, unknown>;
        const qty = parseImportNumber(v['qty'] ?? v['quantity']);
        const avgPrice = parseImportNumber(v['avgPrice'] ?? v['averagePrice'] ?? v['price']);
        if (qty === null) return { ok: false, error: 'invalid_qty', detail: symbol };
        if (avgPrice === null) return { ok: false, error: 'invalid_price', detail: symbol };
        const err = addRow(positions, symbol, qty, avgPrice);
        if (err) return err;
      }
      return { ok: true, data: { positions, cash: cashParsed.cash } };
    }
    // Treat the object itself as a { SYMBOL: { qty, avgPrice } } map.
    for (const [symbol, value] of Object.entries(obj)) {
      if (symbol === 'cash' || symbol === 'version') continue;
      if (!value || typeof value !== 'object') return { ok: false, error: 'invalid_format' };
      const v = value as Record<string, unknown>;
      const qty = parseImportNumber(v['qty'] ?? v['quantity']);
      const avgPrice = parseImportNumber(v['avgPrice'] ?? v['averagePrice'] ?? v['price']);
      if (qty === null) return { ok: false, error: 'invalid_qty', detail: symbol };
      if (avgPrice === null) return { ok: false, error: 'invalid_price', detail: symbol };
      const err = addRow(positions, symbol, qty, avgPrice);
      if (err) return err;
    }
    return { ok: true, data: { positions, cash: cashParsed.cash } };
  }

  // 2) Plain text: one line per position "SYMBOL qty avgPrice" (also ';' or tab)
  //    plus optional "cash 1000". '#' and '//' start comments.
  const positions: Record<string, Position> = {};
  let cash = 0;
  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/(#|\/\/).*$/, '').trim();
    if (!line) continue;
    const parts = line
      .split(/[;\t]+|\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 2 && parts[0].toLowerCase() === 'cash') {
      const c = parseImportNumber(parts[1]);
      if (c === null || c < 0) return { ok: false, error: 'invalid_cash' };
      cash = c;
      continue;
    }
    if (parts.length !== 3) return { ok: false, error: 'invalid_format' };
    const qty = parseImportNumber(parts[1]);
    const avgPrice = parseImportNumber(parts[2]);
    if (qty === null) return { ok: false, error: 'invalid_qty', detail: parts[0].toUpperCase() };
    if (avgPrice === null) {
      return { ok: false, error: 'invalid_price', detail: parts[0].toUpperCase() };
    }
    const err = addRow(positions, parts[0], qty, avgPrice);
    if (err) return err;
  }
  return { ok: true, data: { positions, cash } };
}

/** Replaces positions/cash and clears history, starting P&L from zero at import time. */
export function importPortfolioState(state: TradingState, data: PortfolioImport): TradingState {
  const positions: Record<string, Position> = {};
  let basis = 0;
  for (const [symbol, pos] of Object.entries(data.positions)) {
    if (isFinitePositive(pos.qty) && isFinitePositive(pos.avgPrice)) {
      positions[symbol] = { qty: pos.qty, avgPrice: pos.avgPrice };
      basis += pos.qty * pos.avgPrice;
    }
  }
  const cash =
    typeof data.cash === 'number' && Number.isFinite(data.cash) && data.cash >= 0 ? data.cash : 0;
  return {
    ...state,
    initialCash: basis + cash,
    cash,
    realizedPnl: 0,
    positions,
    trades: [],
    orders: [],
  };
}

/** Serializes the current positions and cash as JSON for a local backup. */
export function serializePortfolio(state: TradingState): string {
  const positions = Object.entries(state.positions)
    .filter(([, pos]) => isFinitePositive(pos.qty) && isFinitePositive(pos.avgPrice))
    .map(([symbol, pos]) => ({ symbol, qty: pos.qty, avgPrice: pos.avgPrice }));
  return JSON.stringify({ version: 1, cash: state.cash, positions }, null, 2);
}

/**
 * Checks resting limit orders against latest prices.
 * Buy limit fills when price <= limitPrice; sell limit fills when price >= limitPrice.
 * Orders that can no longer be executed (e.g. funds/position gone) are cancelled.
 */
export function processLimitOrders(
  state: TradingState,
  prices: Record<string, number>,
  ts = Date.now(),
): LimitSyncResult {
  const fills: { order: LimitOrder; trade: Trade }[] = [];
  const cancelled: LimitOrder[] = [];
  let cur = state;

  // Oldest first so earlier orders have priority.
  for (const order of [...state.orders].reverse()) {
    const price = prices[order.symbol];
    if (!Number.isFinite(price) || price <= 0) continue;
    const triggered = order.side === 'buy' ? price <= order.limitPrice : price >= order.limitPrice;
    if (!triggered) continue;

    const res = executeMarketOrder(cur, {
      symbol: order.symbol,
      side: order.side,
      qty: order.qty,
      price,
      ts,
    });
    if (res.ok) {
      fills.push({ order, trade: res.trade });
      cur = { ...res.state, orders: cur.orders.filter((o) => o.id !== order.id) };
    } else {
      cancelled.push(order);
      cur = { ...cur, orders: cur.orders.filter((o) => o.id !== order.id) };
    }
  }

  return { state: cur, fills, cancelled };
}

/** Computes equity, allocation rows and P&L metrics from current quotes. */
export function computeMetrics(
  state: TradingState,
  quotes: Record<string, QuotePrice>,
): PortfolioMetrics {
  let invested = 0;
  let dayPnl = 0;
  let unrealizedPnl = 0;
  const rows: PositionRow[] = [];

  for (const [symbol, pos] of Object.entries(state.positions)) {
    const quote = quotes[symbol];
    const price = quote && isFinitePositive(quote.price) ? quote.price : pos.avgPrice;
    const value = pos.qty * price;
    const pnl = (price - pos.avgPrice) * pos.qty;
    const pnlPct = pos.avgPrice > 0 ? (price / pos.avgPrice - 1) * 100 : 0;
    const prevClose = quote && isFinitePositive(quote.prevClose) ? quote.prevClose : price;
    const positionDayPnl = pos.qty * (price - prevClose);
    const dayChangePct = prevClose > 0 ? (price / prevClose - 1) * 100 : 0;

    invested += value;
    unrealizedPnl += pnl;
    dayPnl += positionDayPnl;
    rows.push({
      symbol,
      qty: pos.qty,
      avgPrice: pos.avgPrice,
      price,
      value,
      pnl,
      pnlPct,
      weightPct: 0,
      dayPnl: positionDayPnl,
      dayChangePct,
    });
  }

  const equity = state.cash + invested;
  for (const row of rows) row.weightPct = equity > 0 ? (row.value / equity) * 100 : 0;

  rows.sort((a, b) => b.value - a.value);

  const totalPnl = equity - state.initialCash;
  const totalPnlPct = state.initialCash > 0 ? (totalPnl / state.initialCash) * 100 : 0;
  const prevEquity = equity - dayPnl;
  const dayPnlPct = prevEquity > 0 ? (dayPnl / prevEquity) * 100 : 0;

  return {
    equity,
    cash: state.cash,
    invested,
    totalPnl,
    totalPnlPct,
    dayPnl,
    dayPnlPct,
    realizedPnl: state.realizedPnl,
    unrealizedPnl,
    positions: rows,
  };
}
