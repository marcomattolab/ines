import { TRADING_SYSTEM_PROMPT, buildTradingPrompt, symbolName } from './trading-prompt';
import { ASSETS, generateInitialQuote } from './market-engine';
import {
  computeMetrics,
  createInitialState,
  executeMarketOrder,
  placeLimitOrder,
} from './trading-engine';

function sampleQuotes() {
  const out: Record<string, ReturnType<typeof generateInitialQuote>> = {};
  for (const def of ASSETS) out[def.symbol] = generateInitialQuote(def, 0);
  return out;
}

describe('trading-prompt', () => {
  it('builds a prompt for an empty portfolio', () => {
    const state = createInitialState();
    const metrics = computeMetrics(state, sampleQuotes());
    const prompt = buildTradingPrompt({
      state,
      metrics,
      quotes: sampleQuotes(),
      now: Date.UTC(2026, 0, 2),
    });
    expect(TRADING_SYSTEM_PROMPT).toContain('PAPER TRADING');
    expect(TRADING_SYSTEM_PROMPT).toContain('EUR');
    expect(prompt).toContain('Equity: €100,000.00');
    expect(prompt).toContain('Nessuna posizione aperta');
    expect(prompt).toContain('Nessun ordine limite');
    expect(prompt).toContain('Nessuna operazione eseguita');
    expect(prompt).toContain('BTC (Bitcoin');
    expect(prompt).toContain('ANTH (Anthropic PBC (Privata · pre-IPO)');
  });

  it('includes positions, open limit orders and recent trades', () => {
    let state = createInitialState(10000);
    const buy = executeMarketOrder(state, {
      symbol: 'NEXI',
      side: 'buy',
      qty: 2,
      price: 4.5,
      ts: 1,
    });
    expect(buy.ok).toBe(true);
    if (!buy.ok) return;
    state = buy.state;
    const limit = placeLimitOrder(state, {
      symbol: 'NEXI',
      side: 'sell',
      qty: 1,
      limitPrice: 5,
      ts: 2,
    });
    expect(limit.ok).toBe(true);
    if (!limit.ok) return;
    state = limit.state;

    const quotes = sampleQuotes();
    const metrics = computeMetrics(state, quotes);
    const prompt = buildTradingPrompt({ state, metrics, quotes, now: 1 });

    expect(prompt).toContain('NEXI');
    expect(prompt).toContain('Posizioni aperte');
    expect(prompt).toContain('Ordini limite aperti');
    expect(prompt).toContain('Vendita 1.0000 NEXI a €5.00');
    expect(prompt).toContain('BUY 2.0000 NEXI');
    expect(prompt).toContain('carico €');
    expect(prompt).toContain('peso ');
    expect(symbolName('NVDA')).toBe('NVIDIA Corp.');
  });
});
