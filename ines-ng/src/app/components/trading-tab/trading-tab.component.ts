import {
  Component,
  OnInit,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MarketDataService } from '../../core/services/market-data.service';
import { TradingService } from '../../core/services/trading.service';
import {
  ASSETS,
  percentChange,
  type AssetCategory,
  type AssetDef,
  type AssetQuote,
} from '../../core/services/market-engine';
import {
  FEE_RATE,
  computeMetrics,
  maxBuyQty,
  type OrderError,
  type OrderSide,
} from '../../core/services/trading-engine';
import { buildChartPaths } from '../../core/services/trading-chart';
import { TRADING_SYSTEM_PROMPT, buildTradingPrompt } from '../../core/services/trading-prompt';
import { LlmService } from '../../core/services/llm.service';
import { ToastService } from '../../core/services/toast.service';
import { MessageBubbleComponent } from '../../shared/message-bubble/message-bubble.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';
import { ButtonComponent } from '../../shared/components/button/button.component';

const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const USD_SMALL = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});
const QTY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });

type CategoryFilter = 'all' | AssetCategory;

@Component({
  selector: 'app-trading-tab',
  standalone: true,
  imports: [MatIconModule, MessageBubbleComponent, ConfirmDialogComponent, ButtonComponent],
  templateUrl: './trading-tab.component.html',
  styleUrl: './trading-tab.component.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0' },
})
export class TradingTabComponent implements OnInit, OnDestroy {
  readonly market = inject(MarketDataService);
  readonly trading = inject(TradingService);
  readonly llm = inject(LlmService);
  private readonly toast = inject(ToastService);

  readonly feePct = FEE_RATE * 100;
  readonly quickPercents = [25, 50, 75];

  readonly categoryTabs: { id: CategoryFilter; label: string; icon: string }[] = [
    { id: 'all', label: 'Tutti', icon: 'apps' },
    { id: 'crypto', label: 'BTC', icon: 'currency_bitcoin' },
    { id: 'stocks', label: 'Azioni', icon: 'show_chart' },
    { id: 'investments', label: 'Invest.', icon: 'savings' },
  ];

  readonly filter = signal<CategoryFilter>('all');
  readonly selected = signal('BTC');
  readonly side = signal<OrderSide>('buy');
  readonly orderType = signal<'market' | 'limit'>('market');
  readonly qtyInput = signal('');
  readonly limitInput = signal('');
  readonly showResetConfirm = signal(false);
  readonly aiText = signal('');
  readonly aiError = signal('');
  readonly aiGenerating = signal(false);

  readonly selectedDef = computed<AssetDef>(
    () => ASSETS.find((a) => a.symbol === this.selected()) ?? ASSETS[0],
  );
  readonly selectedQuote = computed<AssetQuote | undefined>(
    () => this.market.quotes()[this.selected()],
  );
  readonly selectedChange = computed(() => {
    const q = this.selectedQuote();
    return q ? percentChange(q.price, q.prevClose) : 0;
  });
  readonly selectedPosition = computed(() => {
    return this.trading.state().positions[this.selected()] ?? null;
  });
  readonly posPnl = computed(() => {
    const pos = this.selectedPosition();
    const price = this.selectedQuote()?.price ?? 0;
    return pos && price > 0 ? (price - pos.avgPrice) * pos.qty : 0;
  });
  readonly posPnlPct = computed(() => {
    const pos = this.selectedPosition();
    const price = this.selectedQuote()?.price ?? 0;
    return pos && pos.avgPrice > 0 && price > 0 ? (price / pos.avgPrice - 1) * 100 : 0;
  });

  readonly chart = computed(() => buildChartPaths(this.selectedQuote()?.history ?? []));

  readonly metrics = computed(() => {
    const quotes = this.market.quotes();
    const map: Record<string, { price: number; prevClose: number }> = {};
    for (const q of Object.values(quotes)) {
      map[q.symbol] = { price: q.price, prevClose: q.prevClose };
    }
    return computeMetrics(this.trading.state(), map);
  });

  readonly assetRows = computed(() => {
    const filter = this.filter();
    const quotes = this.market.quotes();
    const positions = this.trading.state().positions;
    return ASSETS.filter((def) => filter === 'all' || def.category === filter).map((def) => {
      const quote = quotes[def.symbol];
      const price = quote?.price ?? def.basePrice;
      const prevClose = quote?.prevClose ?? price;
      const change = percentChange(price, prevClose);
      const spark = buildChartPaths((quote?.history ?? []).slice(-24), 64, 22, 1).line;
      return {
        def,
        quote,
        price,
        change,
        up: change >= 0,
        spark,
        qty: positions[def.symbol]?.qty ?? 0,
      };
    });
  });

  readonly allocation = computed(() => {
    const m = this.metrics();
    const totals: Record<AssetCategory, number> = { crypto: 0, stocks: 0, investments: 0 };
    for (const p of m.positions) {
      const def = ASSETS.find((a) => a.symbol === p.symbol);
      if (def) totals[def.category] += p.value;
    }
    const equity = m.equity > 0 ? m.equity : 1;
    return [
      {
        label: 'BTC',
        value: totals.crypto,
        pct: (totals.crypto / equity) * 100,
        color: '#f59e0b',
      },
      {
        label: 'Azioni',
        value: totals.stocks,
        pct: (totals.stocks / equity) * 100,
        color: 'var(--accent-blue)',
      },
      {
        label: 'Invest.',
        value: totals.investments,
        pct: (totals.investments / equity) * 100,
        color: 'var(--accent-purple)',
      },
      {
        label: 'Cash',
        value: m.cash,
        pct: (m.cash / equity) * 100,
        color: 'var(--text-2)',
      },
    ];
  });

  readonly qty = computed(() => {
    const n = Number.parseFloat(this.qtyInput().replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  });

  readonly orderPrice = computed(() => {
    if (this.orderType() === 'limit') {
      const n = Number.parseFloat(this.limitInput().replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    }
    return this.selectedQuote()?.price ?? 0;
  });

  readonly orderPreview = computed(() => {
    const qty = this.qty();
    const price = this.orderPrice();
    const side = this.side();
    const amount = Number.isFinite(qty * price) ? qty * price : 0;
    const fee = amount * FEE_RATE;
    const total = side === 'buy' ? amount + fee : amount - fee;
    let error: OrderError | null = null;
    if (!Number.isFinite(qty) || qty <= 0) error = 'invalid_qty';
    else if (!Number.isFinite(price) || price <= 0) error = 'invalid_price';
    else if (side === 'buy' && total > this.trading.state().cash + 1e-9) {
      error = 'insufficient_funds';
    } else if (side === 'sell' && qty > (this.selectedPosition()?.qty ?? 0) + 1e-9) {
      error = 'insufficient_qty';
    }
    return { qty, price, amount, fee, total, error };
  });

  readonly submitLabel = computed(() => {
    const symbol = this.selected();
    if (this.orderType() === 'limit') {
      return `Ordine limite ${this.side() === 'buy' ? 'di acquisto' : 'di vendita'} · ${symbol}`;
    }
    return `${this.side() === 'buy' ? 'Acquista' : 'Vendi'} ${symbol}`;
  });

  constructor() {
    effect(() => {
      const quotes = this.market.quotes();
      const prices: Record<string, { price: number; prevClose: number }> = {};
      for (const q of Object.values(quotes)) {
        prices[q.symbol] = { price: q.price, prevClose: q.prevClose };
      }
      untracked(() => {
        const res = this.trading.syncLimitOrders(prices);
        for (const fill of res.fills) {
          this.toast.success(
            `Ordine limite eseguito: ${fill.order.side === 'buy' ? 'acquisto' : 'vendita'} ${this.fmtQty(
              fill.order.qty,
            )} ${fill.order.symbol} @ ${this.fmtUsd(fill.trade.price)}`,
          );
        }
        for (const order of res.cancelled) {
          this.toast.error(
            `Ordine limite annullato (fondi o quantità non disponibili): ${order.symbol}`,
          );
        }
      });
    });
  }

  ngOnInit(): void {
    this.market.start();
  }

  ngOnDestroy(): void {
    this.market.stop();
  }

  selectAsset(symbol: string): void {
    this.selected.set(symbol);
    this.qtyInput.set('');
    this.limitInput.set('');
  }

  quickQty(pct: number): void {
    const price = this.orderPrice();
    const max =
      this.side() === 'buy'
        ? maxBuyQty(this.trading.state().cash, price)
        : (this.selectedPosition()?.qty ?? 0);
    const raw = (max * pct) / 100;
    const factor = 10 ** this.selectedDef().precision;
    const floored = Math.floor(raw * factor + 1e-9) / factor;
    if (floored > 0) this.qtyInput.set(this.trimQty(floored));
  }

  prefillSell(symbol: string, qty: number): void {
    this.selected.set(symbol);
    this.side.set('sell');
    this.orderType.set('market');
    this.qtyInput.set(this.trimQty(qty));
    if (typeof document !== 'undefined') {
      document
        .getElementById('tr-order-ticket')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  submitOrder(): void {
    const preview = this.orderPreview();
    if (preview.error) {
      this.toast.error(this.errorMessage(preview.error));
      return;
    }
    const symbol = this.selected();

    if (this.orderType() === 'market') {
      const quote = this.selectedQuote();
      if (!quote) return;
      const res =
        this.side() === 'buy'
          ? this.trading.buy(symbol, preview.qty, quote.price)
          : this.trading.sell(symbol, preview.qty, quote.price);
      if (!res.ok) {
        this.toast.error(this.errorMessage(res.error));
        return;
      }
      this.toast.success(
        `${this.side() === 'buy' ? 'Acquisto' : 'Vendita'} eseguito: ${this.fmtQty(
          res.trade.qty,
        )} ${symbol} @ ${this.fmtUsd(res.trade.price)}`,
      );
      this.qtyInput.set('');
      if (this.side() === 'sell' && !this.trading.state().positions[symbol]) {
        this.side.set('buy');
      }
      return;
    }

    const res = this.trading.placeLimit(symbol, this.side(), preview.qty, preview.price);
    if (!res.ok) {
      this.toast.error(this.errorMessage(res.error));
      return;
    }
    this.toast.success(
      `Ordine limite ${this.side() === 'buy' ? 'di acquisto' : 'di vendita'} piazzato: ${this.fmtQty(
        res.order.qty,
      )} ${symbol} @ ${this.fmtUsd(res.order.limitPrice)}`,
    );
    this.qtyInput.set('');
    this.limitInput.set('');
  }

  cancelOrder(id: string): void {
    this.trading.cancelOrder(id);
    this.toast.show('Ordine limite annullato');
  }

  resetSession(): void {
    this.trading.reset();
    this.showResetConfirm.set(false);
    this.qtyInput.set('');
    this.limitInput.set('');
    this.side.set('buy');
    this.orderType.set('market');
    this.aiText.set('');
    this.aiError.set('');
    this.toast.success('Sessione resettata: $100.000 di liquidità virtuale');
  }

  async analyzeSession(): Promise<void> {
    if (this.aiGenerating()) return;
    if (!this.llm.isReady()) {
      this.aiError.set(
        "Carica prima il modello LLM locale dalla barra di stato per generare l'analisi.",
      );
      return;
    }
    this.aiGenerating.set(true);
    this.aiError.set('');
    this.aiText.set('');
    try {
      const prompt = buildTradingPrompt({
        state: this.trading.state(),
        metrics: this.metrics(),
        quotes: this.market.quotes(),
      });
      const full = await this.llm.generateQueued(
        TRADING_SYSTEM_PROMPT,
        prompt,
        [],
        (_partial, _done, text) => this.aiText.set(text),
      );
      if (full && full.trim()) this.aiText.set(full);
    } catch (e) {
      this.aiError.set((e as Error)?.message ?? "Errore durante l'analisi AI.");
    } finally {
      this.aiGenerating.set(false);
    }
  }

  categoryLabel(cat: AssetCategory): string {
    if (cat === 'crypto') return 'Crypto';
    if (cat === 'stocks') return 'Azioni';
    return 'Investimenti';
  }

  errorMessage(error: OrderError): string {
    switch (error) {
      case 'invalid_qty':
        return 'Inserisci una quantità valida';
      case 'invalid_price':
        return 'Inserisci un prezzo limite valido';
      case 'insufficient_funds':
        return 'Liquidità insufficiente per questo ordine';
      case 'insufficient_qty':
        return 'Quantità non disponibile nel portafoglio';
    }
  }

  fmtUsd(value: number): string {
    return USD.format(Number.isFinite(value) ? value : 0);
  }

  fmtPrice(value: number): string {
    if (!Number.isFinite(value)) return USD.format(0);
    return value >= 1 ? USD.format(value) : USD_SMALL.format(value);
  }

  fmtSignedUsd(value: number): string {
    const v = Number.isFinite(value) ? value : 0;
    return `${v >= 0 ? '+' : '-'}${USD.format(Math.abs(v))}`;
  }

  fmtPct(value: number): string {
    const v = Number.isFinite(value) ? value : 0;
    return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  }

  fmtQty(value: number): string {
    return QTY.format(Number.isFinite(value) ? value : 0);
  }

  fmtTime(ts: number): string {
    return new Date(ts).toLocaleString('it-IT', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private trimQty(value: number): string {
    return Number(value.toFixed(6)).toString();
  }
}
