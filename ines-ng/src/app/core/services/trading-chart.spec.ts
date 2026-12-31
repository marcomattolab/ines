import { buildChartPaths } from './trading-chart';

describe('trading-chart', () => {
  it('returns empty paths for fewer than two points', () => {
    expect(buildChartPaths([]).line).toBe('');
    expect(buildChartPaths([10]).line).toBe('');
    expect(buildChartPaths([10]).area).toBe('');
  });

  it('builds a line and closed area from price history', () => {
    const chart = buildChartPaths([10, 20, 15], 100, 50, 5);
    expect(chart.line.startsWith('M5.00 ')).toBe(true);
    expect(chart.line).toContain('L');
    expect(chart.area.endsWith('Z')).toBe(true);
    expect(chart.min).toBe(10);
    expect(chart.max).toBe(20);
    expect(chart.up).toBe(true);
    expect(chart.width).toBe(100);
    expect(chart.height).toBe(50);
  });

  it('marks downward series as not up', () => {
    const chart = buildChartPaths([20, 18, 10]);
    expect(chart.up).toBe(false);
  });

  it('ignores non-finite values', () => {
    const chart = buildChartPaths([10, Number.NaN, 12]);
    expect(chart.min).toBe(10);
    expect(chart.max).toBe(12);
  });
});
