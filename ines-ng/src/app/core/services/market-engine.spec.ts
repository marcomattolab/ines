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
  it('exposes only BTC plus the requested stocks', () => {
    expect(ASSETS.map((a) => a.symbol)).toEqual([
      'BTC',
      'NEXI',
      'REPLY',
      'ENI',
      'PST',
      'NVDA',
      'OKLO',
      'ANTH',
    ]);
    expect(assetBySymbol('BTC')?.category).toBe('crypto');
    expect(ASSETS.filter((a) => a.category === 'stocks').length).toBe(7);
    expect(new Set(ASSETS.map((a) => a.symbol)).size).toBe(ASSETS.length);
  });

  it('keeps exchange metadata and base prices for Italian stocks', () => {
    const nexi = assetBySymbol('NEXI')!;
    expect(nexi.exchange).toBe('NEXI.MI');
    const quote = generateInitialQuote(nexi, 0);
    expect(quote.price).toBe(nexi.basePrice);
    expect(quote.prevClose).toBe(quote.history[0]);
    expect(assetBySymbol('REPLY')?.basePrice).toBe(145.8);
    expect(assetBySymbol('ENI')?.basePrice).toBe(25.1);
    expect(assetBySymbol('PST')?.basePrice).toBe(24.84);
  });

  it('generates deterministic initial quotes of HISTORY_LENGTH ending at base price', () => {
    const def = assetBySymbol('NVDA')!;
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
