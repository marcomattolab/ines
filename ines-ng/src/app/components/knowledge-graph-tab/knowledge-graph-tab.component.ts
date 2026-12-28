import { Component, inject, signal, OnInit } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import {
  KnowledgeManagerService,
  KnowledgeDocument,
} from '../../core/services/knowledge-manager.service';
import { DocumentGraphData, GraphPosition, layoutGraph } from '../../core/services/knowledge-graph';
import { ButtonComponent } from '../../shared/components/button/button.component';

@Component({
  selector: 'app-knowledge-graph-tab',
  standalone: true,
  imports: [MatIconModule, ButtonComponent],
  templateUrl: './knowledge-graph-tab.component.html',
  styleUrl: './knowledge-graph-tab.component.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0 h-full' },
})
export class KnowledgeGraphTabComponent implements OnInit {
  private readonly km = inject(KnowledgeManagerService);

  readonly loading = signal(false);
  readonly error = signal('');
  readonly graph = signal<DocumentGraphData | null>(null);
  readonly positions = signal<Map<string, GraphPosition>>(new Map());
  readonly selectedId = signal<string | null>(null);
  readonly related = signal<{ id: string; name: string; weight: number }[]>([]);
  readonly docCount = signal(0);

  async ngOnInit(): Promise<void> {
    await this.refresh();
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

  private applyGraph(g: DocumentGraphData): void {
    this.graph.set(g);
    this.docCount.set(g.nodes.length);
    this.positions.set(layoutGraph(g.nodes, g.edges));
    if (this.selectedId() && !g.nodes.some((n) => n.id === this.selectedId())) {
      this.selectedId.set(null);
      this.related.set([]);
    }
  }
}
