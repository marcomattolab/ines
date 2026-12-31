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
import { PrivacyService } from '../../core/services/privacy.service';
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
  parsePortfolioImport,
  type OrderError,
  type OrderSide,
  type PortfolioImportError,
} from '../../core/services/trading-engine';
import { buildChartPaths } from '../../core/services/trading-chart';
import { TRADING_SYSTEM_PROMPT, buildTradingPrompt } from '../../core/services/trading-prompt';
import { LlmService } from '../../core/services/llm.service';
import { ToastService } from '../../core/services/toast.service';
import { MessageBubbleComponent } from '../../shared/message-bubble/message-bubble.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';
import { ButtonComponent } from '../../shared/components/button/button.component';

const EUR = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const EUR_SMALL = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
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
  readonly privacy = inject(PrivacyService);
  readonly llm = inject(LlmService);
  private readonly toast = inject(ToastService);

  readonly feePct = FEE_RATE * 100;
  readonly quickPercents = [25, 50, 75];

  readonly categoryTabs: { id: CategoryFilter; label: string; icon: string }[] = [
    { id: 'all', label: 'Tutti', icon: 'apps' },
    { id: 'crypto', label: 'BTC', icon: 'currency_bitcoin' },
    { id: 'stocks', label: 'Azioni', icon: 'show_chart' },
  ];

  readonly filter = signal<CategoryFilter>('all');
  readonly selected = signal('BTC');
  readonly side = signal<OrderSide>('buy');
  readonly orderType = signal<'market' | 'limit'>('market');
  readonly qtyInput = signal('');
  readonly limitInput = signal('');
  readonly depositInput = signal('1000');
  readonly showResetConfirm = signal(false);
  readonly showPortfolioEditor = signal(false);
  readonly importText = signal('');
  readonly importError = signal('');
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
            )} ${fill.order.symbol} @ ${this.fmtEur(fill.trade.price)}`,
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
        )} ${symbol} @ ${this.fmtEur(res.trade.price)}`,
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
      )} ${symbol} @ ${this.fmtEur(res.order.limitPrice)}`,
    );
    this.qtyInput.set('');
    this.limitInput.set('');
  }

  cancelOrder(id: string): void {
    this.trading.cancelOrder(id);
    this.toast.show('Ordine limite annullato');
  }

  depositCash(): void {
    const amount = Number.parseFloat(this.depositInput().replace(',', '.'));
    const res = this.trading.deposit(amount);
    if (!res.ok) {
      this.toast.error(this.errorMessage(res.error));
      return;
    }
    this.toast.success(`Liquidità virtuale versata: +${this.fmtEur(amount)}`);
    this.depositInput.set('');
  }

  resetSession(): void {
    this.trading.reset();
    this.showResetConfirm.set(false);
    this.qtyInput.set('');
    this.limitInput.set('');
    this.depositInput.set('1000');
    this.importText.set('');
    this.importError.set('');
    this.side.set('buy');
    this.orderType.set('market');
    this.aiText.set('');
    this.aiError.set('');
    this.toast.success('Sessione resettata: €100.000 di liquidità virtuale, nessuna posizione');
  }

  togglePortfolioEditor(): void {
    this.showPortfolioEditor.update((v) => !v);
    this.importError.set('');
  }

  importPortfolio(): void {
    const res = parsePortfolioImport(this.importText());
    if (!res.ok) {
      this.importError.set(this.importErrorMessage(res.error, res.detail));
      return;
    }
    this.trading.importPortfolio(res.data);
    this.importError.set('');
    this.importText.set('');
    this.showPortfolioEditor.set(false);
    this.qtyInput.set('');
    this.limitInput.set('');
    const count = Object.keys(res.data.positions).length;
    this.toast.success(
      `Portafoglio importato nel browser: ${count} posizioni, liquidità ${this.fmtEur(res.data.cash)}`,
    );
  }

  async loadLocalRepoPortfolio(): Promise<void> {
    const loaded = await this.trading.loadLocalRepoPortfolio();
    if (loaded !== 'ok') {
      this.toast.error(
        loaded === 'invalid'
          ? 'portfolio.local.json non valido: controlla il formato JSON'
          : 'portfolio.local.json non servito: riavvia npm start (o verifica /portfolio.local.json)',
      );
      return;
    }
    this.showPortfolioEditor.set(false);
    this.qtyInput.set('');
    this.limitInput.set('');
    const count = Object.keys(this.trading.state().positions).length;
    this.toast.success(`Portafoglio caricato da portfolio.local.json: ${count} posizioni`);
  }

  async exportPortfolio(): Promise<void> {
    const json = this.trading.exportPortfolio();
    const picker = (
      globalThis as unknown as {
        showSaveFilePicker?: (options: {
          suggestedName?: string;
          types?: { description?: string; accept?: Record<string, string[]> }[];
        }) => Promise<{
          createWritable: () => Promise<{
            write: (data: string) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: 'portfolio.local.json',
          types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        this.toast.success('Portafoglio salvato nel file JSON scelto');
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
        // Fallback to a classic download below.
      }
    }
    if (typeof document === 'undefined') return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'portfolio.local.json';
    a.click();
    URL.revokeObjectURL(url);
    this.toast.success('Backup portafoglio scaricato: salvalo come ines-ng/portfolio.local.json');
  }

  toggleBtcLive(): void {
    if (this.privacy.enabled()) {
      this.toast.error('Modalità privacy attiva: dati live disattivati');
      return;
    }
    const next = !this.market.liveEnabled();
    this.market.setLiveEnabled(next);
    this.toast.show(
      next
        ? 'BTC live attivato: aggiornamenti da Binance ogni 30s'
        : 'BTC live disattivato: dati simulati',
    );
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
      case 'invalid_amount':
        return 'Inserisci un importo valido maggiore di zero';
      case 'insufficient_funds':
        return 'Liquidità insufficiente per questo ordine';
      case 'insufficient_qty':
        return 'Quantità non disponibile nel portafoglio';
    }
  }

  importErrorMessage(error: PortfolioImportError, detail?: string): string {
    switch (error) {
      case 'empty':
        return 'Incolla un portafoglio in JSON o una riga per titolo (es. NEXI 100 5.50)';
      case 'invalid_format':
        return 'Formato non valido: usa JSON o righe "SIMBOLO quantità prezzo_medio"';
      case 'unknown_symbol':
        return `Titolo non supportato: ${detail ?? '?'}`;
      case 'invalid_qty':
        return `Quantità non valida per ${detail ?? 'il titolo'}`;
      case 'invalid_price':
        return `Prezzo medio non valido per ${detail ?? 'il titolo'}`;
      case 'invalid_cash':
        return 'Liquidità non valida (deve essere un numero ≥ 0)';
    }
  }

  fmtEur(value: number): string {
    return EUR.format(Number.isFinite(value) ? value : 0);
  }

  fmtPrice(value: number): string {
    if (!Number.isFinite(value)) return EUR.format(0);
    return value >= 1 ? EUR.format(value) : EUR_SMALL.format(value);
  }

  fmtSignedEur(value: number): string {
    const v = Number.isFinite(value) ? value : 0;
    return `${v >= 0 ? '+' : '-'}${EUR.format(Math.abs(v))}`;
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
