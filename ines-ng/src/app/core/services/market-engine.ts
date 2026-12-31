/**
 * Pure market simulation helpers for the Trading tab.
 *
 * The app has no backend and never sends orders anywhere: this is an on-device
 * paper-trading simulator. BTC can optionally be refreshed from the public
 * Binance klines endpoint (CORS-enabled, no key); stocks and ETFs always use a
 * deterministic seeded random walk so the tab works offline.
 */

export type AssetCategory = 'crypto' | 'stocks' | 'investments';

export interface AssetDef {
  symbol: string;
  name: string;
  category: AssetCategory;
  basePrice: number;
  /** Relative standard deviation of a single simulated tick. */
  volatility: number;
  /** Relative drift per simulated tick. */
  drift: number;
  /** Max decimals allowed for order quantities. */
  precision: number;
  color: string;
}

export type QuoteSource = 'live' | 'simulated';

export interface AssetQuote {
  symbol: string;
  price: number;
  /** Reference price used to compute the session change. */
  prevClose: number;
  /** Recent prices, oldest first. */
  history: number[];
  source: QuoteSource;
  updatedAt: number;
}

export const HISTORY_LENGTH = 60;

export const ASSETS: AssetDef[] = [
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    category: 'crypto',
    basePrice: 67250,
    volatility: 0.004,
    drift: 0.00004,
    precision: 5,
    color: '#f59e0b',
  },
  {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    category: 'stocks',
    basePrice: 232.5,
    volatility: 0.0018,
    drift: 0.00002,
    precision: 3,
    color: '#a5b4fc',
  },
  {
    symbol: 'MSFT',
    name: 'Microsoft Corp.',
    category: 'stocks',
    basePrice: 428.4,
    volatility: 0.0016,
    drift: 0.00002,
    precision: 3,
    color: '#60a5fa',
  },
  {
    symbol: 'NVDA',
    name: 'NVIDIA Corp.',
    category: 'stocks',
    basePrice: 138.2,
    volatility: 0.0026,
    drift: 0.00003,
    precision: 3,
    color: '#34d399',
  },
  {
    symbol: 'TSLA',
    name: 'Tesla Inc.',
    category: 'stocks',
    basePrice: 254.8,
    volatility: 0.003,
    drift: 0.00001,
    precision: 3,
    color: '#f87171',
  },
  {
    symbol: 'AMZN',
    name: 'Amazon.com Inc.',
    category: 'stocks',
    basePrice: 196.4,
    volatility: 0.002,
    drift: 0.00002,
    precision: 3,
    color: '#fbbf24',
  },
  {
    symbol: 'GOOGL',
    name: 'Alphabet Inc.',
    category: 'stocks',
    basePrice: 178.9,
    volatility: 0.0018,
    drift: 0.00002,
    precision: 3,
    color: '#93c5fd',
  },
  {
    symbol: 'SPY',
    name: 'S&P 500 ETF',
    category: 'investments',
    basePrice: 585.3,
    volatility: 0.0008,
    drift: 0.00001,
    precision: 3,
    color: '#5ee3b4',
  },
  {
    symbol: 'QQQ',
    name: 'Nasdaq 100 ETF',
    category: 'investments',
    basePrice: 505.7,
    volatility: 0.001,
    drift: 0.00001,
    precision: 3,
    color: '#56d9ff',
  },
  {
    symbol: 'URTH',
    name: 'MSCI World ETF',
    category: 'investments',
    basePrice: 118.4,
    volatility: 0.0007,
    drift: 0.00001,
    precision: 3,
    color: '#bf92ff',
  },
  {
    symbol: 'GLD',
    name: 'Gold ETF',
    category: 'investments',
    basePrice: 248.1,
    volatility: 0.0009,
    drift: 0.00001,
    precision: 3,
    color: '#ffd869',
  },
];

export function assetBySymbol(symbol: string): AssetDef | undefined {
  return ASSETS.find((a) => a.symbol === symbol);
}

/** FNV-1a hash → 32-bit unsigned seed for the PRNG. */
export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG (mulberry32) returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function roundPrice(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = value >= 1 ? 100 : 1_000_000;
  return Math.round(value * factor) / factor;
}

export function percentChange(price: number, reference: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(reference) || reference <= 0) return 0;
  return ((price - reference) / reference) * 100;
}

/** Builds a deterministic quote with `HISTORY_LENGTH` points ending at `basePrice`. */
export function generateInitialQuote(def: AssetDef, now = Date.now()): AssetQuote {
  const rand = mulberry32(hashSeed(def.symbol));
  const raw: number[] = [1];
  for (let i = 1; i < HISTORY_LENGTH; i++) {
    const shock = (rand() * 2 - 1) * def.volatility * 0.8;
    raw.push(raw[i - 1] * (1 + def.drift + shock));
  }
  const scale = def.basePrice / raw[raw.length - 1];
  const history = raw.map((v) => roundPrice(v * scale));
  const price = history[history.length - 1];
  return {
    symbol: def.symbol,
    price,
    prevClose: history[0] || price,
    history,
    source: 'simulated',
    updatedAt: now,
  };
}

/** Advances a simulated quote by one random-walk tick. */
export function stepSimulatedQuote(
  def: AssetDef,
  quote: AssetQuote,
  rand: () => number,
  now = Date.now(),
): AssetQuote {
  const shock = (rand() * 2 - 1) * def.volatility;
  const floor = def.basePrice * 0.1;
  const nextPrice = roundPrice(Math.max(floor, quote.price * (1 + def.drift + shock)));
  const history = [...quote.history.slice(-(HISTORY_LENGTH - 1)), nextPrice];
  return {
    ...quote,
    price: nextPrice,
    history,
    updatedAt: now,
  };
}
