import { Injectable, effect, inject, signal } from '@angular/core';
import { StorageService } from './storage.service';
import {
  cancelLimitOrder,
  createInitialState,
  executeMarketOrder,
  normalizeState,
  placeLimitOrder,
  processLimitOrders,
  type LimitResult,
  type LimitSyncResult,
  type OrderResult,
  type OrderSide,
  type QuotePrice,
  type TradingState,
} from './trading-engine';

const STATE_KEY = 'ines_trading_state_v1';

/**
 * Paper-trading portfolio persisted in localStorage (privacy-gated via StorageService).
 * State transitions live in the pure `trading-engine` module.
 */
@Injectable({ providedIn: 'root' })
export class TradingService {
  private readonly storage = inject(StorageService);
  private readonly _state = signal<TradingState>(this.load());
  readonly state = this._state.asReadonly();

  constructor() {
    effect(() => this.storage.set(STATE_KEY, this._state()));
  }

  private load(): TradingState {
    return normalizeState(this.storage.get<unknown>(STATE_KEY));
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

  /** Checks resting limit orders against latest prices and applies fills/cancellations. */
  syncLimitOrders(quotes: Record<string, QuotePrice>, ts = Date.now()): LimitSyncResult {
    const prices: Record<string, number> = {};
    for (const [symbol, q] of Object.entries(quotes)) prices[symbol] = q.price;
    const res = processLimitOrders(this._state(), prices, ts);
    if (res.fills.length || res.cancelled.length) this._state.set(res.state);
    return res;
  }

  reset(): void {
    this._state.set(createInitialState());
  }
}
