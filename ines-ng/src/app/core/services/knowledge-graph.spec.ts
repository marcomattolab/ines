import { describe, it, expect } from 'vitest';
import { centroid, keywordSimilarity, buildDocumentGraph, layoutGraph } from './knowledge-graph';

describe('knowledge-graph — keywordSimilarity', () => {
  it('is 1 for identical frequency maps', () => {
    const a = new Map([
      ['ai', 2],
      ['progetto', 1],
    ]);
    expect(keywordSimilarity(a, new Map(a))).toBeCloseTo(1);
  });

  it('is 0 for disjoint maps', () => {
    expect(keywordSimilarity(new Map([['a', 1]]), new Map([['b', 1]]))).toBe(0);
  });

  it('is 0 when one map is empty', () => {
    expect(keywordSimilarity(new Map([['a', 1]]), new Map())).toBe(0);
  });
});

describe('knowledge-graph — centroid', () => {
  it('returns a unit vector from the mean direction', () => {
    const c = centroid([
      [1, 0, 0],
      [1, 0, 0],
    ]);
    expect(c).not.toBeNull();
    expect(c![0]).toBeCloseTo(1);
    expect(c![1]).toBeCloseTo(0);
  });

  it('ignores vectors of mismatched length', () => {
    const c = centroid([
      [0, 1, 0],
      [1, 0],
    ]);
    expect(c).toEqual([0, 1, 0]);
  });

  it('returns null for empty input', () => {
    expect(centroid([])).toBeNull();
    expect(centroid([[]])).toBeNull();
  });
});

describe('knowledge-graph — buildDocumentGraph', () => {
  it('links documents sharing keywords (no embeddings)', () => {
    const docs = [
      { id: 'd1', name: 'A' },
      { id: 'd2', name: 'B' },
    ];
    const chunks = [
      { docId: 'd1', keywords: ['progetto', 'roadmap'] },
      { docId: 'd1', keywords: ['progetto'] },
      { docId: 'd2', keywords: ['progetto', 'roadmap'] },
    ];
    const g = buildDocumentGraph(docs, chunks);
    expect(g.nodes).toHaveLength(2);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].weight).toBeGreaterThan(0);
  });

  it('links documents by semantic similarity when embeddings are present', () => {
    const docs = [
      { id: 'd1', name: 'A' },
      { id: 'd2', name: 'B' },
    ];
    const chunks = [
      { docId: 'd1', keywords: [], embedding: [1, 0, 0] },
      { docId: 'd2', keywords: [], embedding: [0.9, 0.1, 0] },
    ];
    const g = buildDocumentGraph(docs, chunks, { keywordWeight: 0 });
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].weight).toBeGreaterThan(0.5);
  });

  it('drops unrelated documents', () => {
    const docs = [
      { id: 'd1', name: 'A' },
      { id: 'd2', name: 'B' },
    ];
    const chunks = [
      { docId: 'd1', keywords: ['alpha'] },
      { docId: 'd2', keywords: ['beta'] },
    ];
    const g = buildDocumentGraph(docs, chunks);
    expect(g.edges).toHaveLength(0);
  });

  it('limits edges per node', () => {
    const docs = ['hub', 'a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id }));
    const chunks = [
      { docId: 'hub', keywords: ['x'] },
      { docId: 'a', keywords: ['x'] },
      { docId: 'b', keywords: ['x'] },
      { docId: 'c', keywords: ['x'] },
      { docId: 'd', keywords: ['x'] },
      { docId: 'e', keywords: ['x'] },
    ];
    const g = buildDocumentGraph(docs, chunks, { maxPerNode: 2 });
    const hubEdges = g.edges.filter((e) => e.source === 'hub' || e.target === 'hub');
    expect(hubEdges.length).toBeLessThanOrEqual(2);
  });
});

describe('knowledge-graph — layoutGraph', () => {
  it('positions every node inside the canvas', () => {
    const nodes = [
      { id: 'a', name: 'A', chunks: 1 },
      { id: 'b', name: 'B', chunks: 3 },
    ];
    const edges = [{ source: 'a', target: 'b', weight: 0.5 }];
    const pos = layoutGraph(nodes, edges, { width: 900, height: 560 });
    expect(pos.size).toBe(2);
    for (const p of pos.values()) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(900);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(560);
    }
  });

  it('centers a single node', () => {
    const pos = layoutGraph([{ id: 'a', name: 'A', chunks: 1 }], []);
    expect(pos.get('a')).toEqual({ x: 450, y: 280 });
  });
});
