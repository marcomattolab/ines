import {
  Component,
  inject,
  signal,
  OnInit,
  AfterViewInit,
  OnDestroy,
  ElementRef,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { KnowledgeManagerService } from '../../core/services/knowledge-manager.service';
import { DocumentGraphData, GraphPosition, layoutGraph } from '../../core/services/knowledge-graph';
import { ButtonComponent } from '../../shared/components/button/button.component';

const BASE_W = 900;
const BASE_H = 560;
const MIN_W = 160;
const MAX_W = 5000;

interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

@Component({
  selector: 'app-knowledge-graph-tab',
  standalone: true,
  imports: [MatIconModule, ButtonComponent],
  templateUrl: './knowledge-graph-tab.component.html',
  styleUrl: './knowledge-graph-tab.component.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0 h-full' },
})
export class KnowledgeGraphTabComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly km = inject(KnowledgeManagerService);

  readonly loading = signal(false);
  readonly error = signal('');
  readonly graph = signal<DocumentGraphData | null>(null);
  readonly positions = signal<Map<string, GraphPosition>>(new Map());
  readonly selectedId = signal<string | null>(null);
  readonly related = signal<{ id: string; name: string; weight: number }[]>([]);
  readonly docCount = signal(0);
  readonly viewBox = signal<ViewBox>({ x: 0, y: 0, w: BASE_W, h: BASE_H });

  private readonly viewport = viewChild.required<ElementRef<HTMLDivElement>>('graphViewport');
  private readonly wheelHandler = (e: WheelEvent) => this.onWheel(e);
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  ngAfterViewInit(): void {
    // Non-passive wheel listener so zoom can preventDefault() reliably.
    this.viewport().nativeElement.addEventListener('wheel', this.wheelHandler, {
      passive: false,
    });
  }

  ngOnDestroy(): void {
    this.viewport().nativeElement.removeEventListener('wheel', this.wheelHandler);
  }

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      let g = await this.km.getGraph();
      if (!g) g = await this.km.buildGraph();
      this.applyGraph(g);
    } catch (e: unknown) {
      this.error.set((e as Error)?.message ?? 'Impossibile caricare il grafo.');
    }
    this.loading.set(false);
  }

  async rebuild(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.applyGraph(await this.km.buildGraph());
    } catch (e: unknown) {
      this.error.set((e as Error)?.message ?? 'Impossibile costruire il grafo.');
    }
    this.loading.set(false);
  }

  async select(id: string): Promise<void> {
    this.selectedId.set(id);
    this.related.set(await this.km.relatedDocuments(id, 6));
  }

  nodeRadius(chunks: number): number {
    return 10 + Math.min(14, Math.sqrt(Math.max(1, chunks)) * 4);
  }

  nodeName(id: string): string {
    return this.graph()?.nodes.find((n) => n.id === id)?.name ?? id;
  }

  // ── Zoom & pan ──

  zoomIn(): void {
    this.zoomBy(0.8);
  }

  zoomOut(): void {
    this.zoomBy(1.25);
  }

  resetZoom(): void {
    this.viewBox.set({ x: 0, y: 0, w: BASE_W, h: BASE_H });
  }

  onWheel(e: WheelEvent): void {
    e.preventDefault();
    const svg = this.svgEl();
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // Keep the point under the cursor fixed while zooming.
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const vb = this.viewBox();
    const factor = e.deltaY < 0 ? 0.9 : 1.1;
    const w = Math.min(MAX_W, Math.max(MIN_W, vb.w * factor));
    const scale = w / vb.w;
    const h = vb.h * scale;
    const mx = vb.x + px * vb.w;
    const my = vb.y + py * vb.h;
    this.viewBox.set({ x: mx - px * w, y: my - py * h, w, h });
  }

  onPointerDown(e: PointerEvent): void {
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  }

  onPointerMove(e: PointerEvent): void {
    if (!this.dragging) return;
    const svg = this.svgEl();
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;

    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    const vb = this.viewBox();
    const scaleX = vb.w / rect.width;
    const scaleY = vb.h / rect.height;
    this.viewBox.set({ x: vb.x - dx * scaleX, y: vb.y - dy * scaleY, w: vb.w, h: vb.h });
  }

  onPointerUp(): void {
    this.dragging = false;
  }

  private svgEl(): SVGSVGElement | null {
    return this.viewport().nativeElement.querySelector('svg.kg-svg');
  }

  private zoomBy(factor: number): void {
    const vb = this.viewBox();
    const w = Math.min(MAX_W, Math.max(MIN_W, vb.w * factor));
    const scale = w / vb.w;
    const h = vb.h * scale;
    const cx = vb.x + vb.w / 2;
    const cy = vb.y + vb.h / 2;
    this.viewBox.set({ x: cx - w / 2, y: cy - h / 2, w, h });
  }

  private applyGraph(g: DocumentGraphData): void {
    this.graph.set(g);
    this.docCount.set(g.nodes.length);
    this.positions.set(layoutGraph(g.nodes, g.edges));
    this.resetZoom();
    if (this.selectedId() && !g.nodes.some((n) => n.id === this.selectedId())) {
      this.selectedId.set(null);
      this.related.set([]);
    }
  }
}
