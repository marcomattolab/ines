import {
  Component,
  effect,
  inject,
  computed,
  signal,
  OnInit,
  OnDestroy,
  SecurityContext,
  ElementRef,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { marked } from 'marked';
import {
  DocumentStudioService,
  computePercent,
  elapsedSeconds,
  etaSeconds,
  formatDuration,
  isFinishedStatus,
  statusLabel as docStatusLabel,
} from '../../core/services/document-studio.service';
import type { DocFsRoots } from '../../core/services/document-studio.service';
import { ToastService } from '../../core/services/toast.service';
import { ButtonComponent } from '../../shared/components/button/button.component';

const STUDIO_PREFS_KEY = 'ines_doc_studio_prefs';

interface StudioPrefs {
  source: string;
  output: string;
  recursive: boolean;
  overwrite: boolean;
}

@Component({
  selector: 'app-document-studio-tab',
  standalone: true,
  imports: [FormsModule, MatIconModule],
  templateUrl: './document-studio-tab.component.html',
  styleUrl: './document-studio-tab.component.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0 h-full' },
})
export class DocumentStudioTabComponent implements OnInit, OnDestroy {
  readonly studio = inject(DocumentStudioService);
  readonly toast = inject(ToastService);
  private readonly http = inject(HttpClient);
  private readonly sanitizer = inject(DomSanitizer);

  readonly sourceDir = signal('');
  readonly outputDir = signal('');
  readonly recursive = signal(true);
  readonly overwrite = signal(false);
  readonly now = signal(Date.now());

  readonly infoOpen = signal(false);
  readonly infoHtml = signal<SafeHtml | null>(null);
  readonly infoLoading = signal(false);
  readonly infoError = signal('');

  // Directory picker
  readonly pickerOpen = signal(false);
  readonly pickerTarget = signal<'source' | 'output'>('source');
  readonly pickerPath = signal('');
  readonly pickerParent = signal('');
  readonly pickerDirs = signal<string[]>([]);
  readonly pickerFiles = signal<string[]>([]);
  readonly pickerLoading = signal(false);
  readonly pickerError = signal('');
  readonly roots = signal<DocFsRoots | null>(null);

  private readonly modalBody = viewChild<ElementRef<HTMLElement>>('modalBody');
  private mermaidP: Promise<any> | null = null;

  readonly percent = computed(() => {
    const job = this.studio.job();
    return job ? computePercent(job) : 0;
  });

  readonly isFinished = computed(() => {
    const job = this.studio.job();
    return job ? isFinishedStatus(job.status) : false;
  });

  readonly isStarting = computed(
    () =>
      this.studio.starting() ||
      (!!this.studio.job() && !this.isFinished() && this.studio.job()!.total === 0),
  );

  readonly elapsed = computed(() => {
    const job = this.studio.job();
    return job ? elapsedSeconds(job, this.now()) : 0;
  });

  readonly eta = computed(() => {
    const job = this.studio.job();
    return job ? etaSeconds(job, this.now()) : null;
  });

  constructor() {
    const prefs = this.loadPrefs();
    this.sourceDir.set(prefs.source);
    this.outputDir.set(prefs.output);
    this.recursive.set(prefs.recursive);
    this.overwrite.set(prefs.overwrite);

    // Keep elapsed/ETA fresh on every poll update.
    effect(
      () => {
        this.studio.job();
        this.now.set(Date.now());
      },
      { allowSignalWrites: true },
    );

    // Persist folder paths and options.
    effect(() => this.savePrefs());

    effect(() => {
      const err = this.studio.error();
      if (err) this.toast.error(err);
    });
  }

  ngOnInit(): void {
    this.studio.checkHealth();
    this.loadRoots();
  }

  ngOnDestroy(): void {
    this.studio.stopPolling();
  }

  start(): void {
    const src = this.sourceDir().trim();
    const out = this.outputDir().trim();
    if (!src || !out) {
      this.toast.show('Inserisci la cartella sorgente e la cartella di destinazione.');
      return;
    }
    this.studio.startJob(src, out, this.recursive(), this.overwrite());
  }

  labelForStatus(status: string): string {
    return docStatusLabel(status);
  }

  fmtTime(s: number): string {
    return formatDuration(s);
  }

  openInfo(): void {
    if (this.infoOpen()) {
      this.infoOpen.set(false);
      return;
    }
    this.infoOpen.set(true);
    if (this.infoHtml()) return;

    this.infoLoading.set(true);
    this.infoError.set('');
    this.http.get('docs/document-studio.md', { responseType: 'text' }).subscribe({
      next: (md) => {
        const html = marked.parse(md, { breaks: true }) as string;
        const safe = this.sanitizer.sanitize(SecurityContext.HTML, html) ?? '';
        this.infoHtml.set(this.sanitizer.bypassSecurityTrustHtml(safe));
        this.infoLoading.set(false);
        setTimeout(() => this.renderMermaidBlocks(), 0);
      },
      error: () => {
        this.infoError.set('Impossibile caricare la documentazione.');
        this.infoLoading.set(false);
      },
    });
  }

  closeInfo(): void {
    this.infoOpen.set(false);
  }

  // ---- Directory picker ----

  private loadRoots(): void {
    this.studio.fsRoots().subscribe({
      next: (r) => this.roots.set(r),
      error: () => {
        /* backend offline: il picker mostrerà l'errore quando aperto */
      },
    });
  }

  openPicker(target: 'source' | 'output'): void {
    this.pickerTarget.set(target);
    this.pickerOpen.set(true);
    this.pickerError.set('');
    const current = target === 'source' ? this.sourceDir() : this.outputDir();
    const startFrom = () => {
      const fallback = this.roots()?.home || this.roots()?.demo || '';
      const start = current.trim() || fallback;
      this.browseTo(start, fallback);
    };
    if (this.roots()) {
      startFrom();
    } else {
      // Assicura che le radici rapide siano disponibili prima di navigare.
      this.studio.fsRoots().subscribe({
        next: (r) => {
          this.roots.set(r);
          startFrom();
        },
        error: () => startFrom(),
      });
    }
  }

  closePicker(): void {
    this.pickerOpen.set(false);
  }

  browseTo(path: string, fallbackOnError?: string): void {
    if (!path) return;
    this.pickerLoading.set(true);
    this.pickerError.set('');
    this.studio.browseFs(path).subscribe({
      next: (res) => {
        this.pickerPath.set(res.path);
        this.pickerParent.set(res.parent || '');
        this.pickerDirs.set(res.dirs || []);
        this.pickerFiles.set(res.files || []);
        this.pickerLoading.set(false);
      },
      error: (err) => {
        // Se la cartella salvata non esiste più, torna a una radice valida.
        if (fallbackOnError && fallbackOnError !== path) {
          this.browseTo(fallbackOnError);
          return;
        }
        this.pickerError.set(err?.error?.detail ?? 'Impossibile leggere la directory.');
        this.pickerLoading.set(false);
      },
    });
  }

  goParent(): void {
    if (this.pickerParent()) this.browseTo(this.pickerParent());
  }

  selectCurrent(): void {
    if (!this.pickerPath()) return;
    if (this.pickerTarget() === 'source') {
      this.sourceDir.set(this.pickerPath());
    } else {
      this.outputDir.set(this.pickerPath());
    }
    this.closePicker();
  }

  basename(path: string): string {
    const trimmed = path.replace(/\/+$/, '');
    const idx = trimmed.lastIndexOf('/');
    return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
  }

  private loadPrefs(): StudioPrefs {
    try {
      const raw = localStorage.getItem(STUDIO_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<StudioPrefs>;
        return {
          source: typeof p.source === 'string' ? p.source : '',
          output: typeof p.output === 'string' ? p.output : '',
          recursive: typeof p.recursive === 'boolean' ? p.recursive : true,
          overwrite: typeof p.overwrite === 'boolean' ? p.overwrite : false,
        };
      }
    } catch {
      /* ignore */
    }
    return { source: '', output: '', recursive: true, overwrite: false };
  }

  private savePrefs(): void {
    try {
      localStorage.setItem(
        STUDIO_PREFS_KEY,
        JSON.stringify({
          source: this.sourceDir(),
          output: this.outputDir(),
          recursive: this.recursive(),
          overwrite: this.overwrite(),
        }),
      );
    } catch {
      /* ignore */
    }
  }

  private getMermaid(): Promise<any> {
    if (!this.mermaidP) {
      this.mermaidP = import('mermaid').then((m) => {
        m.default.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'loose' });
        return m.default;
      });
    }
    return this.mermaidP;
  }

  private renderMermaidBlocks(): void {
    const el = this.modalBody()?.nativeElement;
    if (!el) return;
    el.querySelectorAll('code.language-mermaid:not([data-rendered])').forEach((block) =>
      this.renderMermaidBlock(block as HTMLElement),
    );
  }

  private async renderMermaidBlock(block: HTMLElement): Promise<void> {
    const code = (block.textContent || '').trim();
    if (!code) return;
    block.setAttribute('data-rendered', 'true');
    const pre = block.closest('pre') ?? block;
    try {
      const mermaid = await this.getMermaid();
      const id = 'mm-' + Math.random().toString(36).slice(2, 10);
      const { svg } = await mermaid.render(id, code);
      const container = document.createElement('div');
      container.className = 'ds-mermaid';
      container.innerHTML = svg;
      pre.replaceWith(container);
    } catch {
      pre.classList.add('ds-mermaid-failed');
    }
  }
}
