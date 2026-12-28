import { cosineSimilarity } from './embedding.service';

/**
 * Pure, dependency-light helpers for the local knowledge graph that links
 * documents by semantic similarity (chunk embedding centroids) and by shared
 * keywords. No model call is needed at query time: embeddings and keywords are
 * already stored on the chunks.
 */

export interface GraphDocInput {
  id: string;
  name: string;
}

export interface GraphChunkInput {
  docId: string;
  keywords: string[];
  embedding?: number[];
}

export interface GraphNodeData {
  id: string;
  name: string;
  chunks: number;
}

export interface GraphEdgeData {
  source: string;
  target: string;
  weight: number;
}

export interface DocumentGraphData {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}

export interface GraphLayoutOptions {
  width?: number;
  height?: number;
  iterations?: number;
}

export interface GraphPosition {
  x: number;
  y: number;
}

/** Average direction of a set of vectors (unit-length), or null when empty. */
export function centroid(vectors: number[][]): number[] | null {
  const same = vectors.filter((v) => v && v.length > 0 && v.length === vectors[0]?.length);
  if (!same.length) return null;
  const dim = same[0].length;
  const out = new Array(dim).fill(0);
  for (const v of same) {
    for (let i = 0; i < dim; i++) out[i] += v[i];
  }
  const norm = Math.sqrt(out.reduce((s, x) => s + x * x, 0)) || 1;
  for (let i = 0; i < dim; i++) out[i] /= norm;
  return out;
}

/** Weighted Jaccard similarity between two keyword frequency maps (0..1). */
export function keywordSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  let union = 0;
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) {
    const ca = a.get(k) ?? 0;
    const cb = b.get(k) ?? 0;
    inter += Math.min(ca, cb);
    union += Math.max(ca, cb);
  }
  return union === 0 ? 0 : inter / union;
}

export interface BuildGraphOptions {
  /** Edges below this score are dropped. */
  minEdge?: number;
  /** Max edges kept per document (keeps the graph readable). */
  maxPerNode?: number;
  semanticWeight?: number;
  keywordWeight?: number;
}

/**
 * Builds an undirected document graph from chunk data. Score is a blend of
 * semantic similarity (centroid of chunk embeddings) and keyword overlap; when
 * embeddings are missing it falls back to keywords only.
 */
export function buildDocumentGraph(
  docs: GraphDocInput[],
  chunks: GraphChunkInput[],
  opts: BuildGraphOptions = {},
): DocumentGraphData {
  const minEdge = opts.minEdge ?? 0.15;
  const maxPerNode = opts.maxPerNode ?? 4;
  const semanticWeight = opts.semanticWeight ?? 0.7;
  const keywordWeight = opts.keywordWeight ?? 0.3;

  const byDoc = new Map<string, GraphChunkInput[]>();
  for (const c of chunks) {
    const list = byDoc.get(c.docId);
    if (list) list.push(c);
    else byDoc.set(c.docId, [c]);
  }

  const docsList = docs.filter((d) => byDoc.has(d.id));
  const nodes: GraphNodeData[] = docsList.map((d) => ({
    id: d.id,
    name: d.name,
    chunks: byDoc.get(d.id)!.length,
  }));

  interface Sig {
    keywords: Map<string, number>;
    center: number[] | null;
  }
  const sigs = new Map<string, Sig>();
  for (const d of docsList) {
    const cs = byDoc.get(d.id)!;
    const keywords = new Map<string, number>();
    const vectors: number[][] = [];
    for (const c of cs) {
      for (const k of c.keywords || []) keywords.set(k, (keywords.get(k) ?? 0) + 1);
      if (c.embedding?.length) vectors.push(c.embedding);
    }
    sigs.set(d.id, { keywords, center: centroid(vectors) });
  }

  const edges: GraphEdgeData[] = [];
  for (let i = 0; i < docsList.length; i++) {
    for (let j = i + 1; j < docsList.length; j++) {
      const a = docsList[i];
      const b = docsList[j];
      const sa = sigs.get(a.id)!;
      const sb = sigs.get(b.id)!;
      const kw = keywordSimilarity(sa.keywords, sb.keywords);
      let score: number;
      if (sa.center && sb.center) {
        const sem = Math.max(0, cosineSimilarity(sa.center, sb.center));
        score = semanticWeight * sem + keywordWeight * kw;
      } else {
        score = kw;
      }
      if (score >= minEdge) {
        edges.push({ source: a.id, target: b.id, weight: Math.min(1, score) });
      }
    }
  }

  // Keep only the strongest edges per node so the graph stays readable.
  edges.sort((x, y) => y.weight - x.weight);
  const perNode = new Map<string, number>();
  const pruned: GraphEdgeData[] = [];
  for (const e of edges) {
    const cs = perNode.get(e.source) ?? 0;
    const ct = perNode.get(e.target) ?? 0;
    if (cs >= maxPerNode || ct >= maxPerNode) continue;
    pruned.push(e);
    perNode.set(e.source, cs + 1);
    perNode.set(e.target, ct + 1);
  }

  return { nodes, edges: pruned };
}

/**
 * Minimal force-directed layout (deterministic: seeded on a circle, no random
 * jitter). Good enough for small document graphs rendered as SVG.
 */
export function layoutGraph(
  nodes: GraphNodeData[],
  edges: GraphEdgeData[],
  opts: GraphLayoutOptions = {},
): Map<string, GraphPosition> {
  const width = opts.width ?? 900;
  const height = opts.height ?? 560;
  const iterations = opts.iterations ?? 180;
  const cx = width / 2;
  const cy = height / 2;
  const n = nodes.length;

  const pos = new Map<string, GraphPosition>();
  if (n === 1) {
    pos.set(nodes[0].id, { x: cx, y: cy });
    return pos;
  }
  nodes.forEach((nd, i) => {
    const ang = (2 * Math.PI * i) / n - Math.PI / 2;
    const r = Math.min(width, height) * 0.36;
    pos.set(nd.id, { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) });
  });

  const validEdges = edges.filter((e) => pos.has(e.source) && pos.has(e.target));

  for (let it = 0; it < iterations; it++) {
    // Repulsion between every pair of nodes.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = pos.get(nodes[i].id)!;
        const b = pos.get(nodes[j].id)!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = 0.01 * (i + 1);
          dy = 0.01 * (j + 1);
          d2 = dx * dx + dy * dy;
        }
        const d = Math.sqrt(d2);
        const rep = 2200 / d2;
        const fx = (dx / d) * rep;
        const fy = (dy / d) * rep;
        a.x -= fx;
        a.y -= fy;
        b.x += fx;
        b.y += fy;
      }
    }
    // Spring attraction along edges (weighted).
    for (const e of validEdges) {
      const a = pos.get(e.source)!;
      const b = pos.get(e.target)!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d * d) / 220) * (0.25 + e.weight);
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      a.x += fx;
      a.y += fy;
      b.x -= fx;
      b.y -= fy;
    }
    // Gentle gravity toward the center + clamp inside the canvas.
    for (const nd of nodes) {
      const p = pos.get(nd.id)!;
      p.x += (cx - p.x) * 0.02;
      p.y += (cy - p.y) * 0.02;
      const margin = 64;
      p.x = Math.min(width - margin, Math.max(margin, p.x));
      p.y = Math.min(height - margin, Math.max(margin, p.y));
    }
  }
  return pos;
}
