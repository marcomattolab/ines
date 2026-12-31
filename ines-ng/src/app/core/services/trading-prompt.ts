import { ASSETS, assetBySymbol, percentChange, type AssetQuote } from './market-engine';
import type { PortfolioMetrics, TradingState } from './trading-engine';

export const TRADING_SYSTEM_PROMPT = `You are INES, an on-device trading coach inside a PAPER TRADING simulator.
You receive a snapshot of the user's virtual portfolio, recent simulated trades and market data.
Respond in Italian, concise and concrete, using Markdown with exactly these sections:
## 📊 Panoramica sessione
## 💼 Posizioni e rischi
## 🎯 Suggerimenti educativi
Rules:
- Use ONLY the numbers provided; never invent prices, news or fundamentals.
- Mention concentration risk, cash buffer and the difference between BTC, stocks and ETFs when relevant.
- Be educational: end with one short line reminding that this is a simulation and not financial advice.
- Keep the whole answer under 220 words.`;

export interface TradingPromptInput {
  state: TradingState;
  metrics: PortfolioMetrics;
  quotes: Record<string, AssetQuote>;
  now?: number;
}

function num(value: number, digits = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Builds the user prompt summarizing the paper-trading session. */
export function buildTradingPrompt(input: TradingPromptInput): string {
  const { state, metrics, quotes } = input;
  const now = input.now ?? Date.now();
  const lines: string[] = [];

  lines.push('Ecco lo stato della mia sessione di paper trading. Analizzala.');
  lines.push(`Data/ora: ${new Date(now).toISOString()}`);
  lines.push('');
  lines.push('### Conto virtuale');
  lines.push(`- Equity: $${num(metrics.equity)}`);
  lines.push(`- Liquidità: $${num(metrics.cash)}`);
  lines.push(`- Investito: $${num(metrics.invested)}`);
  lines.push(`- P&L totale: $${num(metrics.totalPnl)} (${num(metrics.totalPnlPct)}%)`);
  lines.push(`- P&L giornaliero: $${num(metrics.dayPnl)} (${num(metrics.dayPnlPct)}%)`);
  lines.push(
    `- Realizzato: $${num(metrics.realizedPnl)} · Non realizzato: $${num(metrics.unrealizedPnl)}`,
  );
  lines.push('');

  lines.push('### Posizioni aperte');
  if (!metrics.positions.length) {
    lines.push('- Nessuna posizione aperta.');
  } else {
    for (const p of metrics.positions) {
      lines.push(
        `- ${p.symbol}: ${num(p.qty, 4)} unità, prezzo medio $${num(p.avgPrice)}, prezzo attuale $${num(
          p.price,
        )}, valore $${num(p.value)}, P&L $${num(p.pnl)} (${num(p.pnlPct)}%)`,
      );
    }
  }
  lines.push('');

  lines.push('### Ordini limite aperti');
  if (!state.orders.length) {
    lines.push('- Nessun ordine limite.');
  } else {
    for (const o of state.orders) {
      lines.push(
        `- ${o.side === 'buy' ? 'Acquisto' : 'Vendita'} ${num(o.qty, 4)} ${o.symbol} a $${num(o.limitPrice)}`,
      );
    }
  }
  lines.push('');

  lines.push('### Mercato');
  for (const def of ASSETS) {
    const q = quotes[def.symbol];
    if (!q) continue;
    const change = percentChange(q.price, q.prevClose);
    lines.push(
      `- ${def.symbol} (${def.name}, ${def.category}): $${num(q.price)} (${num(change)}%) [${
        q.source === 'live' ? 'live Binance' : 'simulato'
      }]`,
    );
  }
  lines.push('');

  lines.push('### Ultime operazioni');
  const recent = state.trades.slice(0, 8);
  if (!recent.length) {
    lines.push('- Nessuna operazione eseguita.');
  } else {
    for (const t of recent) {
      const realized =
        t.side === 'sell' && typeof t.realizedPnl === 'number'
          ? ` · P&L realizzato $${num(t.realizedPnl)}`
          : '';
      lines.push(
        `- ${t.side === 'buy' ? 'BUY' : 'SELL'} ${num(t.qty, 4)} ${t.symbol} @ $${num(
          t.price,
        )} · totale $${num(t.total)}${realized}`,
      );
    }
  }
  lines.push('');
  lines.push(`Universo titoli disponibile: ${ASSETS.map((a) => a.symbol).join(', ')}`);
  lines.push('Analizza la sessione e dammi indicazioni educative.');
  return lines.join('\n');
}

/** Exposed for callers that need a quick label for a symbol. */
export function symbolName(symbol: string): string {
  return assetBySymbol(symbol)?.name ?? symbol;
}
