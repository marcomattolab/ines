/**
 * SVG chart geometry helpers (pure) used by the Trading tab.
 * Coordinates are in a fixed viewBox so the chart scales responsively.
 */

export interface ChartPaths {
  line: string;
  area: string;
  min: number;
  max: number;
  up: boolean;
  width: number;
  height: number;
}

export function buildChartPaths(
  history: number[],
  width = 300,
  height = 110,
  padding = 6,
): ChartPaths {
  const points = history.filter((n) => Number.isFinite(n));
  if (points.length < 2) {
    return { line: '', area: '', min: 0, max: 0, up: true, width, height };
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;

  const coords = points.map((value, i) => {
    const x = padding + (i / (points.length - 1)) * innerW;
    const y = padding + (1 - (value - min) / span) * innerH;
    return [x, y] as const;
  });

  const line = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(' ');

  const baseline = (height - padding).toFixed(2);
  const right = (width - padding).toFixed(2);
  const left = padding.toFixed(2);
  const area = `${line} L${right} ${baseline} L${left} ${baseline} Z`;

  return {
    line,
    area,
    min,
    max,
    up: points[points.length - 1] >= points[0],
    width,
    height,
  };
}
