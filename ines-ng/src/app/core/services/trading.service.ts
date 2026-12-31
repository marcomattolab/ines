import { Injectable, effect, inject, signal } from '@angular/core';
import { PrivacyService } from './privacy.service';
import { StorageService } from './storage.service';
import {
  cancelLimitOrder,
  createSeedState,
  depositCash,
  executeMarketOrder,
  importPortfolioState,
  normalizeState,
  parsePortfolioImport,
  placeLimitOrder,
  processLimitOrders,
  serializePortfolio,
  type DepositResult,
  type LimitResult,
  type LimitSyncResult,
  type OrderResult,
  type OrderSide,
  type PortfolioImport,
  type QuotePrice,
  type TradingState,
} from './trading-engine';

const STATE_KEY = 'ines_trading_state_v2';
const LOCAL_REPO_PORTFOLIO_URL = 'portfolio.local.json';

/**
 * Paper-trading portfolio persisted in localStorage (privacy-gated via StorageService).
 * State transitions live in the pure `trading-engine` module.
 *
 * Personal data is never hardcoded in source: if present in the local repo,
 * `ines-ng/portfolio.local.json` (gitignored) is loaded at startup when there is
 * no saved browser state, or on demand via `loadLocalRepoPortfolio()`.
 */
@Injectable({ providedIn: 'root' })
export class TradingService {
  private readonly storage = inject(StorageService);
  private readonly privacy = inject(PrivacyService);
  private readonly storedState = this.storage.get<unknown>(STATE_KEY);
  private readonly _state = signal<TradingState>(normalizeState(this.storedState));
  readonly state = this._state.asReadonly();

  constructor() {
    effect(() => this.storage.set(STATE_KEY, this._state()));
    // First run / cleared storage: try the local repo backup (same-origin static
    // file, gracefully ignored if missing). Skipped in privacy mode.
    if (this.storedState == null && !this.privacy.enabled()) {
      void this.loadLocalRepoPortfolio();
    }
  }

  /**
   * Loads the gitignored local repo JSON (`ines-ng/portfolio.local.json`) into
   * the portfolio.
   */
  async loadLocalRepoPortfolio(): Promise<'ok' | 'missing' | 'invalid'> {
    if (typeof fetch !== 'function') return 'missing';
    try {
      const res = await fetch(`${LOCAL_REPO_PORTFOLIO_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return 'missing';
      const text = await res.text();
      if (text.trimStart().startsWith('<')) return 'missing';
      const parsed = parsePortfolioImport(text);
      if (!parsed.ok) return 'invalid';
      this.importPortfolio(parsed.data);
      return 'ok';
    } catch {
      return 'missing';
    }
  }

  buy(symbol: string, qty: number, price: number, ts = Date.now()): OrderResult {
    const res = executeMarketOrder(this._state(), { symbol, side: 'buy', qty, price, ts });
    if (res.ok) this._state.set(res.state);
    return res;
  }

  sell(symbol: string, qty: number, price: number, ts = Date.now()): OrderResult {
    const res = executeMarketOrder(this._state(), { symbol, side: 'sell', qty, price, ts });
    if (res.ok) this._state.set(res.state);
    return res;
  }

  placeLimit(
    symbol: string,
    side: OrderSide,
    qty: number,
    limitPrice: number,
    ts = Date.now(),
  ): LimitResult {
    const res = placeLimitOrder(this._state(), { symbol, side, qty, limitPrice, ts });
    if (res.ok) this._state.set(res.state);
    return res;
  }

  cancelOrder(id: string): void {
    const next = cancelLimitOrder(this._state(), id);
    if (next !== this._state()) this._state.set(next);
  }

  /** Adds virtual cash (also increases initial capital, so P&L is unchanged). */
  deposit(amount: number): DepositResult {
    const res = depositCash(this._state(), amount);
    if (res.ok) this._state.set(res.state);
    return res;
  }

  /** Checks resting limit orders against latest prices and applies fills/cancellations. */
  syncLimitOrders(quotes: Record<string, QuotePrice>, ts = Date.now()): LimitSyncResult {
    const prices: Record<string, number> = {};
    for (const [symbol, q] of Object.entries(quotes)) prices[symbol] = q.price;
    const res = processLimitOrders(this._state(), prices, ts);
    if (res.fills.length || res.cancelled.length) this._state.set(res.state);
    return res;
  }

  reset(): void {
    this._state.set(createSeedState());
  }

  /** Replaces positions/cash with data imported by the user (stored only in this browser). */
  importPortfolio(data: PortfolioImport): void {
    this._state.set(importPortfolioState(this._state(), data));
  }

  /** JSON snapshot of the current positions and cash (for local backup). */
  exportPortfolio(): string {
    return serializePortfolio(this._state());
  }
}
