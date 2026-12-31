import { Injectable, inject, signal } from '@angular/core';
import { StorageService } from './storage.service';
import { PrivacyService } from './privacy.service';
import {
  ASSETS,
  HISTORY_LENGTH,
  assetBySymbol,
  generateInitialQuote,
  hashSeed,
  mulberry32,
  stepSimulatedQuote,
  type AssetQuote,
} from './market-engine';

const MARKET_KEY = 'ines_trading_market_v2';
const LIVE_KEY = 'ines_trading_live_v1';
const TICK_MS = 3000;
const BTC_REFRESH_MS = 30000;
const BINANCE_BTC_KLINES =
  'https://api.binance.com/api/v3/klines?symbol=BTCEUR&interval=1h&limit=64';
const SAVE_EVERY_TICKS = 5;

/**
 * Market data for the Trading tab (prices in EUR).
 * - Everything is simulated locally by default: zero network requests.
 * - BTC live 1h BTCEUR klines from Binance are only fetched after the user
 *   explicitly enables live data (`setLiveEnabled(true)`), and never while
 *   PrivacyService is active.
 * - Stocks use a deterministic local random walk seeded by symbol.
 */
@Injectable({ providedIn: 'root' })
export class MarketDataService {
  private readonly storage = inject(StorageService);
  private readonly privacy = inject(PrivacyService);
  private readonly _quotes = signal<Record<string, AssetQuote>>(this.loadQuotes());
  readonly quotes = this._quotes.asReadonly();
  /** True while BTC live data from Binance is being used. */
  readonly btcLive = signal(false);
  /** User preference: allow fetching live BTC data from Binance. Default OFF. */
  readonly liveEnabled = signal(this.storage.get<boolean>(LIVE_KEY) === true);

  private timer: ReturnType<typeof setInterval> | null = null;
  private btcTimer: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private readonly rngs = new Map<string, () => number>();

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (this.liveEnabled() && !this.privacy.enabled()) this.startBtcPolling();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopBtcPolling();
    this.saveQuotes();
  }

  /** Enables/disables live BTC data. Network is only touched when enabled. */
  setLiveEnabled(enabled: boolean): void {
    this.liveEnabled.set(enabled);
    this.storage.set(LIVE_KEY, enabled);
    if (enabled && !this.privacy.enabled()) {
      this.startBtcPolling();
    } else {
      this.stopBtcPolling();
      this.btcLive.set(false);
      this._quotes.update((q) => {
        const btc = q['BTC'];
        if (!btc || btc.source !== 'live') return q;
        return { ...q, BTC: { ...btc, source: 'simulated' } };
      });
    }
  }

  /** Advances all simulated quotes by one tick (skips hidden tabs). */
  tick(now = Date.now()): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const current = this._quotes();
    const next: Record<string, AssetQuote> = { ...current };
    for (const def of ASSETS) {
      const quote = current[def.symbol] ?? generateInitialQuote(def, now);
      if (quote.source === 'live') continue;
      next[def.symbol] = stepSimulatedQuote(def, quote, this.rngFor(def.symbol), now);
    }
    this._quotes.set(next);
    this.ticks += 1;
    if (this.ticks % SAVE_EVERY_TICKS === 0) this.saveQuotes();
  }

  /** Fetches live BTC/EUR 1h klines from Binance. Returns false on any failure. */
  async refreshBtc(): Promise<boolean> {
    if (!this.liveEnabled() || this.privacy.enabled()) {
      this.btcLive.set(false);
      return false;
    }
    try {
      const res = await fetch(BINANCE_BTC_KLINES);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw: unknown = await res.json();
      if (!Array.isArray(raw) || raw.length < 2) throw new Error('empty klines');

      const closes = raw
        .map((k) => Number.parseFloat(String((k as unknown[])[4])))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (closes.length < 2) throw new Error('no closes');

      const prevClose = closes.length >= 25 ? closes[closes.length - 25] : closes[0];
      const def = assetBySymbol('BTC');
      if (!def) throw new Error('BTC missing');

      const quote: AssetQuote = {
        symbol: 'BTC',
        price: closes[closes.length - 1],
        prevClose,
        history: closes.slice(-HISTORY_LENGTH),
        source: 'live',
        updatedAt: Date.now(),
      };
      this._quotes.update((q) => ({ ...q, BTC: quote }));
      this.btcLive.set(true);
      return true;
    } catch {
      this.btcLive.set(false);
      // Resume simulated ticks for BTC after a failed live refresh.
      this._quotes.update((q) => {
        const btc = q['BTC'];
        if (!btc || btc.source !== 'live') return q;
        return { ...q, BTC: { ...btc, source: 'simulated' } };
      });
      return false;
    }
  }

  private startBtcPolling(): void {
    if (!this.liveEnabled() || this.privacy.enabled()) return;
    if (!this.btcTimer) {
      this.btcTimer = setInterval(() => void this.refreshBtc(), BTC_REFRESH_MS);
    }
    void this.refreshBtc();
  }

  private stopBtcPolling(): void {
    if (this.btcTimer) {
      clearInterval(this.btcTimer);
      this.btcTimer = null;
    }
  }

  private rngFor(symbol: string): () => number {
    let rng = this.rngs.get(symbol);
    if (!rng) {
      const seed = hashSeed(`${symbol}:${Date.now()}:${Math.random()}`);
      rng = mulberry32(seed);
      this.rngs.set(symbol, rng);
    }
    return rng;
  }

  private loadQuotes(): Record<string, AssetQuote> {
    const stored = this.storage.get<unknown>(MARKET_KEY);
    const raw =
      stored && typeof stored === 'object' ? (stored as Record<string, Partial<AssetQuote>>) : {};
    const now = Date.now();
    const result: Record<string, AssetQuote> = {};
    for (const def of ASSETS) {
      const s = raw[def.symbol];
      const history =
        s && Array.isArray(s.history)
          ? s.history.filter(
              (n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0,
            )
          : [];
      if (
        s &&
        typeof s.price === 'number' &&
        Number.isFinite(s.price) &&
        s.price > 0 &&
        typeof s.prevClose === 'number' &&
        Number.isFinite(s.prevClose) &&
        s.prevClose > 0 &&
        history.length >= 2
      ) {
        result[def.symbol] = {
          symbol: def.symbol,
          price: s.price,
          prevClose: s.prevClose,
          history: history.slice(-HISTORY_LENGTH),
          // Stored live data is stale until the next successful refresh.
          source: 'simulated',
          updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : now,
        };
      } else {
        result[def.symbol] = generateInitialQuote(def, now);
      }
    }
    return result;
  }

  private saveQuotes(): void {
    this.storage.set(MARKET_KEY, this._quotes());
  }
}
