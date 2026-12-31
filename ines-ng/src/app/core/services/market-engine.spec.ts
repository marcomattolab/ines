import {
  ASSETS,
  HISTORY_LENGTH,
  assetBySymbol,
  generateInitialQuote,
  hashSeed,
  mulberry32,
  percentChange,
  stepSimulatedQuote,
} from './market-engine';

describe('market-engine', () => {
  it('exposes a BTC asset plus stocks and investments', () => {
    expect(assetBySymbol('BTC')?.category).toBe('crypto');
    expect(ASSETS.some((a) => a.category === 'stocks')).toBe(true);
    expect(ASSETS.some((a) => a.category === 'investments')).toBe(true);
    expect(new Set(ASSETS.map((a) => a.symbol)).size).toBe(ASSETS.length);
  });

  it('generates deterministic initial quotes of HISTORY_LENGTH ending at base price', () => {
    const def = assetBySymbol('AAPL')!;
    const a = generateInitialQuote(def, 1000);
    const b = generateInitialQuote(def, 2000);
    expect(a.history.length).toBe(HISTORY_LENGTH);
    expect(a.price).toBe(a.history[a.history.length - 1]);
    expect(a.prevClose).toBe(a.history[0]);
    expect(a.source).toBe('simulated');
    expect(a.updatedAt).toBe(1000);
    expect(b.history).toEqual(a.history);
    expect(a.price).toBeCloseTo(def.basePrice, 1);
    expect(a.history.every((n) => n > 0)).toBe(true);
  });

  it('advances a simulated quote keeping history capped and positive', () => {
    const def = assetBySymbol('BTC')!;
    const quote = generateInitialQuote(def, 0);
    const next = stepSimulatedQuote(def, quote, () => 0.5, 5000);
    expect(next.history.length).toBe(HISTORY_LENGTH);
    expect(next.price).toBeGreaterThan(0);
    expect(next.updatedAt).toBe(5000);
    expect(next.source).toBe('simulated');
    expect(next.price).toBeCloseTo(quote.price * (1 + def.drift), 1);
    expect(next.history[next.history.length - 1]).toBe(next.price);
  });

  it('computes percent change safely', () => {
    expect(percentChange(110, 100)).toBeCloseTo(10);
    expect(percentChange(90, 100)).toBeCloseTo(-10);
    expect(percentChange(100, 0)).toBe(0);
    expect(percentChange(Number.NaN, 100)).toBe(0);
  });

  it('has a deterministic PRNG', () => {
    const a = mulberry32(hashSeed('seed'));
    const b = mulberry32(hashSeed('seed'));
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
    expect(seqA.every((n) => n >= 0 && n < 1)).toBe(true);
  });
});
