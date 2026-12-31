import {
  FEE_RATE,
  STARTING_CASH,
  cancelLimitOrder,
  computeMetrics,
  createInitialState,
  createSeedState,
  depositCash,
  executeMarketOrder,
  importPortfolioState,
  maxBuyQty,
  normalizeState,
  parsePortfolioImport,
  placeLimitOrder,
  processLimitOrders,
  serializePortfolio,
} from './trading-engine';

function buy(state: ReturnType<typeof createInitialState>, qty: number, price: number) {
  const res = executeMarketOrder(state, { symbol: 'BTC', side: 'buy', qty, price, ts: 1 });
  if (!res.ok) throw new Error(res.error);
  return res;
}

function sell(state: ReturnType<typeof createInitialState>, qty: number, price: number) {
  const res = executeMarketOrder(state, { symbol: 'BTC', side: 'sell', qty, price, ts: 2 });
  if (!res.ok) throw new Error(res.error);
  return res;
}

describe('trading-engine', () => {
  it('creates an empty state with starting cash', () => {
    const state = createInitialState();
    expect(state.cash).toBe(STARTING_CASH);
    expect(state.positions).toEqual({});
    expect(state.trades).toEqual([]);
    expect(state.orders).toEqual([]);
  });

  it('has a generic empty seed with no personal positions in source', () => {
    const seed = createSeedState();
    expect(seed).toEqual(createInitialState());
    expect(seed.cash).toBe(STARTING_CASH);
    expect(seed.positions).toEqual({});
  });

  it('buys with fee included in average price', () => {
    const res = buy(createInitialState(), 2, 100);
    const trade = res.trade;
    const amount = 200;
    const fee = amount * FEE_RATE;
    expect(trade.side).toBe('buy');
    expect(trade.fee).toBeCloseTo(fee);
    expect(trade.total).toBeCloseTo(amount + fee);
    expect(res.state.cash).toBeCloseTo(STARTING_CASH - amount - fee);
    expect(res.state.positions['BTC'].qty).toBe(2);
    expect(res.state.positions['BTC'].avgPrice).toBeCloseTo((amount + fee) / 2);
    expect(res.state.trades.length).toBe(1);
    expect(res.state.trades[0].id).toBe(trade.id);
  });

  it('averages entry price across multiple buys', () => {
    const first = buy(createInitialState(), 1, 100);
    const second = executeMarketOrder(first.state, {
      symbol: 'BTC',
      side: 'buy',
      qty: 1,
      price: 200,
      ts: 3,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const pos = second.state.positions['BTC'];
    expect(pos.qty).toBe(2);
    const expected = (100 * (1 + FEE_RATE) + 200 * (1 + FEE_RATE)) / 2;
    expect(pos.avgPrice).toBeCloseTo(expected);
  });

  it('rejects invalid orders and insufficient funds', () => {
    const state = createInitialState(100);
    expect(executeMarketOrder(state, { symbol: 'BTC', side: 'buy', qty: 0, price: 10 })).toEqual({
      ok: false,
      error: 'invalid_qty',
    });
    expect(executeMarketOrder(state, { symbol: 'BTC', side: 'buy', qty: 1, price: -1 })).toEqual({
      ok: false,
      error: 'invalid_price',
    });
    expect(executeMarketOrder(state, { symbol: 'BTC', side: 'buy', qty: 2, price: 100 })).toEqual({
      ok: false,
      error: 'insufficient_funds',
    });
    expect(executeMarketOrder(state, { symbol: 'BTC', side: 'sell', qty: 1, price: 100 })).toEqual({
      ok: false,
      error: 'insufficient_qty',
    });
  });

  it('sells partially and fully, tracking realized P&L', () => {
    const bought = buy(createInitialState(), 2, 100).state;
    const partial = sell(bought, 1, 150);
    expect(partial.state.positions['BTC'].qty).toBe(1);
    expect(partial.trade.realizedPnl).toBeCloseTo(150 * (1 - FEE_RATE) - 100 * (1 + FEE_RATE));
    expect(partial.state.realizedPnl).toBeCloseTo(partial.trade.realizedPnl!);
    expect(partial.state.cash).toBeCloseTo(
      STARTING_CASH - 200 * (1 + FEE_RATE) + 150 * (1 - FEE_RATE),
    );

    const full = sell(partial.state, 1, 120);
    expect(full.state.positions['BTC']).toBeUndefined();
  });

  it('rejects selling more than held', () => {
    const state = buy(createInitialState(), 1, 100).state;
    expect(executeMarketOrder(state, { symbol: 'BTC', side: 'sell', qty: 2, price: 100 })).toEqual({
      ok: false,
      error: 'insufficient_qty',
    });
  });

  it('computes metrics with total P&L equal to realized + unrealized', () => {
    const bought = buy(createInitialState(), 2, 100).state;
    const quotes = { BTC: { price: 110, prevClose: 105 } };
    const metrics = computeMetrics(bought, quotes);
    expect(metrics.invested).toBeCloseTo(220);
    expect(metrics.equity).toBeCloseTo(bought.cash + 220);
    expect(metrics.totalPnl).toBeCloseTo(metrics.realizedPnl + metrics.unrealizedPnl);
    expect(metrics.dayPnl).toBeCloseTo(2 * (110 - 105));
    expect(metrics.positions.length).toBe(1);
    expect(metrics.positions[0].symbol).toBe('BTC');
    expect(metrics.positions[0].pnl).toBeCloseTo((110 - 100 * (1 + FEE_RATE)) * 2);
    expect(metrics.positions[0].weightPct).toBeCloseTo((220 / metrics.equity) * 100, 6);
    expect(metrics.positions[0].dayChangePct).toBeCloseTo(((110 - 105) / 105) * 100, 6);
  });

  it('computes max buy quantity net of fees', () => {
    const qty = maxBuyQty(1000, 100);
    expect(qty * 100 * (1 + FEE_RATE)).toBeCloseTo(1000);
    expect(maxBuyQty(1000, 0)).toBe(0);
  });

  it('places, cancels and triggers limit orders', () => {
    const start = createInitialState(10000);
    const placed = placeLimitOrder(start, {
      symbol: 'NEXI',
      side: 'buy',
      qty: 10,
      limitPrice: 5,
      ts: 1,
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.state.orders.length).toBe(1);

    const cancelled = cancelLimitOrder(placed.state, placed.order.id);
    expect(cancelled.orders.length).toBe(0);

    const notTriggered = processLimitOrders(placed.state, { NEXI: 5.2 }, 2);
    expect(notTriggered.fills.length).toBe(0);
    expect(notTriggered.state.orders.length).toBe(1);

    const triggered = processLimitOrders(placed.state, { NEXI: 4.9 }, 3);
    expect(triggered.fills.length).toBe(1);
    expect(triggered.state.orders.length).toBe(0);
    expect(triggered.state.positions['NEXI'].qty).toBe(10);
    expect(triggered.fills[0].trade.price).toBe(4.9);
    expect(triggered.state.trades.length).toBe(1);
  });

  it('triggers sell limit orders only above limit price and cancels when position is gone', () => {
    const start = buy(createInitialState(10000), 1, 100).state;
    const placed = placeLimitOrder(start, {
      symbol: 'BTC',
      side: 'sell',
      qty: 1,
      limitPrice: 120,
      ts: 1,
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;

    expect(processLimitOrders(placed.state, { BTC: 119 }, 2).fills.length).toBe(0);
    const filled = processLimitOrders(placed.state, { BTC: 121 }, 3);
    expect(filled.fills.length).toBe(1);
    expect(filled.state.positions['BTC']).toBeUndefined();

    // Order placed while holding, then position sold elsewhere -> limit cancelled.
    const placed2 = placeLimitOrder(start, {
      symbol: 'BTC',
      side: 'sell',
      qty: 1,
      limitPrice: 120,
      ts: 1,
    });
    if (!placed2.ok) return;
    const flat = sell(placed2.state, 1, 110).state;
    const result = processLimitOrders(flat, { BTC: 130 }, 4);
    expect(result.fills.length).toBe(0);
    expect(result.cancelled.length).toBe(1);
    expect(result.state.orders.length).toBe(0);
  });

  it('validates limit order funds and quantity', () => {
    const state = createInitialState(50);
    expect(
      placeLimitOrder(state, { symbol: 'NEXI', side: 'buy', qty: 1, limitPrice: 100 }),
    ).toEqual({ ok: false, error: 'insufficient_funds' });
    expect(
      placeLimitOrder(state, { symbol: 'NEXI', side: 'sell', qty: 1, limitPrice: 100 }),
    ).toEqual({ ok: false, error: 'insufficient_qty' });
    expect(placeLimitOrder(state, { symbol: 'NEXI', side: 'buy', qty: 1, limitPrice: 0 })).toEqual({
      ok: false,
      error: 'invalid_price',
    });
  });

  it('normalizes persisted state safely', () => {
    expect(normalizeState(null)).toEqual(createSeedState());
    expect(normalizeState('garbage')).toEqual(createSeedState());

    const valid = buy(createInitialState(5000), 1, 100).state;
    expect(normalizeState(valid)).toEqual(valid);

    const dirty = normalizeState({
      cash: -5,
      positions: { BTC: { qty: 0, avgPrice: 10 }, NEXI: { qty: 1, avgPrice: 10 } },
      trades: [{ id: 'x' }],
      orders: 'nope',
    });
    expect(dirty.cash).toBe(STARTING_CASH);
    expect(dirty.initialCash).toBe(STARTING_CASH);
    expect(dirty.positions['BTC']).toBeUndefined();
    expect(dirty.positions['NEXI']).toEqual({ qty: 1, avgPrice: 10 });
    expect(dirty.trades).toEqual([]);
    expect(dirty.orders).toEqual([]);
  });

  it('deposits virtual cash without changing total P&L', () => {
    const seed = createSeedState();
    expect(depositCash(seed, 0)).toEqual({ ok: false, error: 'invalid_amount' });
    expect(depositCash(seed, Number.NaN)).toEqual({ ok: false, error: 'invalid_amount' });
    expect(depositCash(seed, -100)).toEqual({ ok: false, error: 'invalid_amount' });

    const res = depositCash(seed, 1000);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cash).toBe(seed.cash + 1000);
    expect(res.state.initialCash).toBeCloseTo(seed.initialCash + 1000, 2);
    expect(res.state.positions).toEqual(seed.positions);

    const metrics = computeMetrics(res.state, {});
    expect(metrics.cash).toBe(seed.cash + 1000);
    expect(metrics.totalPnl).toBeCloseTo(0, 6);
    expect(metrics.equity).toBeCloseTo(res.state.initialCash, 2);
  });

  it('parses portfolio imports from JSON and text lines', () => {
    expect(
      parsePortfolioImport(
        JSON.stringify({ cash: 500, positions: [{ symbol: 'UNKNOWN', qty: 10, avgPrice: 2 }] }),
      ),
    ).toEqual({ ok: false, error: 'unknown_symbol', detail: 'UNKNOWN' });

    const mapRes = parsePortfolioImport(
      JSON.stringify({ cash: 500, NEXI: { qty: 10, avgPrice: 3 } }),
    );
    expect(mapRes).toEqual({
      ok: true,
      data: { cash: 500, positions: { NEXI: { qty: 10, avgPrice: 3 } } },
    });

    const lines = parsePortfolioImport(`# commento\nNEXI;10;3,50\nBTC 0.5 60000\ncash 1000`);
    expect(lines.ok).toBe(true);
    if (!lines.ok) return;
    expect(lines.data.cash).toBe(1000);
    expect(lines.data.positions['NEXI'].qty).toBe(10);
    expect(lines.data.positions['NEXI'].avgPrice).toBeCloseTo(3.5);
    expect(lines.data.positions['BTC'].avgPrice).toBe(60000);
  });

  it('merges duplicate symbols on import and rejects invalid rows', () => {
    const merged = parsePortfolioImport(
      JSON.stringify([
        { symbol: 'NEXI', qty: 10, avgPrice: 2 },
        { symbol: 'NEXI', qty: 10, avgPrice: 4 },
      ]),
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.data.positions['NEXI']).toEqual({ qty: 20, avgPrice: 3 });

    expect(parsePortfolioImport('')).toEqual({ ok: false, error: 'empty' });
    expect(parsePortfolioImport('{bad')).toEqual({ ok: false, error: 'invalid_format' });
    expect(parsePortfolioImport('NEXI 0 3')).toEqual({
      ok: false,
      error: 'invalid_qty',
      detail: 'NEXI',
    });
    expect(parsePortfolioImport('NEXI 1 -2')).toEqual({
      ok: false,
      error: 'invalid_price',
      detail: 'NEXI',
    });
    expect(parsePortfolioImport('cash -1')).toEqual({ ok: false, error: 'invalid_cash' });
    expect(parsePortfolioImport('NEXI 1')).toEqual({ ok: false, error: 'invalid_format' });
  });

  it('imports a portfolio and clears history, starting P&L from zero', () => {
    const start = buy(createInitialState(10000), 1, 100).state;
    const parsed = parsePortfolioImport('NEXI 10 3.5\nBTC 0.5 60000\ncash 1000');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const imported = importPortfolioState(start, parsed.data);
    expect(imported.positions).toEqual({
      NEXI: { qty: 10, avgPrice: 3.5 },
      BTC: { qty: 0.5, avgPrice: 60000 },
    });
    expect(imported.cash).toBe(1000);
    expect(imported.initialCash).toBeCloseTo(10 * 3.5 + 0.5 * 60000 + 1000, 6);
    expect(imported.realizedPnl).toBe(0);
    expect(imported.trades).toEqual([]);
    expect(imported.orders).toEqual([]);
  });

  it('serializes the portfolio in a parseable JSON backup', () => {
    const state = importPortfolioState(createInitialState(), {
      cash: 250,
      positions: { NEXI: { qty: 5, avgPrice: 2.5 }, BTC: { qty: 0.1, avgPrice: 50000 } },
    });
    const exported = serializePortfolio(state);
    const parsed = parsePortfolioImport(exported);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.cash).toBe(250);
    expect(parsed.data.positions).toEqual(state.positions);
  });
});
