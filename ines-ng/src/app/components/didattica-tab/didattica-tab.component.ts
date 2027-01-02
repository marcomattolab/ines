import { Component, inject, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import {
  DidatticaService,
  Materia,
  Classe,
  Programmazione,
  Modulo,
  Attivita,
  Materiale,
  TipoProgrammazione,
  TipoAttivita,
  StatoAttivita,
  TipoMateriale,
  PianoAnnuale,
  VocePiano,
  VoceCategoria,
  StatoVoce,
  Documento,
  TipoDocumento,
} from '../../core/services/didattica.service';
import { ToastService } from '../../core/services/toast.service';
import { DomUtilsService } from '../../core/services/dom-utils.service';
import { I18nService } from '../../core/services/i18n.service';
import { LlmService } from '../../core/services/llm.service';
import { JsonParserService } from '../../core/services/json-parser.service';
import { DidatticaFilesService } from '../../core/services/didattica-files.service';
import { TextProcessingService } from '../../core/services/text-processing.service';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';

type View =
  | 'panoramica'
  | 'dashboard'
  | 'materie'
  | 'classi'
  | 'programmazioni'
  | 'attivita'
  | 'materiali'
  | 'archivio'
  | 'piano';

interface Colore {
  key: string;
  label: string;
  hex: string;
}

const SYSTEM_PIANO = `Sei un assistente per la pianificazione didattica di un docente della scuola secondaria di secondo grado (classe di concorso A041 - Scienze e tecnologie informatiche).

Il tuo compito è produrre il piano di documentazione e degli step per l'anno scolastico indicato, tenendo conto delle materie e delle classi del docente.

Rispondi SOLO con un oggetto JSON (niente markdown, niente backtick) in questo formato:
{
  "titolo": "Piano annuale 2025/2026",
  "voci": [
    {"titolo": "...", "categoria": "programmazione", "periodo": "Settembre", "note": "...", "scadenza": "2025-09-30"}
  ]
}

- "categoria" deve essere una tra: programmazione, classe, verifiche, laboratorio, sicurezza, collegiali, inclusione, altro.
- "periodo" deve essere uno tra: Settembre, Ottobre, Novembre-Dicembre, Gennaio, Febbraio-Marzo, Aprile, Maggio, Giugno, Tutto l'anno.
- Genera da 20 a 30 voci concrete e specifiche, distribuite correttamente sull'anno scolastico, includendo: programmazione disciplinare e per competenze, prove d'ingresso, analisi della classe, UDA, griglie di valutazione, attività di laboratorio, verifiche e valutazioni, recupero, scrutini, programmi svolti, relazioni finali, documentazione esami di Stato (se classi quinte), PDP/PEI, sicurezza di laboratorio e verbali collegiali.
- "scadenza" (opzionale) in formato YYYY-MM-DD.
- Scrivi in italiano.`;

@Component({
  selector: 'app-didattica-tab',
  standalone: true,
  imports: [FormsModule, MatIconModule, ButtonComponent, ConfirmDialogComponent],
  templateUrl: './didattica-tab.component.html',
  styleUrl: './didattica-tab.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0' },
})
export class DidatticaTabComponent {
  readonly svc = inject(DidatticaService);
  readonly toast = inject(ToastService);
  readonly dom = inject(DomUtilsService);
  readonly i18n = inject(I18nService);
  readonly llm = inject(LlmService);
  private readonly jsonParser = inject(JsonParserService);
  readonly files = inject(DidatticaFilesService);
  private readonly textProc = inject(TextProcessingService);

  // ── Navigazione ────────────────────────────────────────────────────────

  readonly view = signal<View>('panoramica');
  readonly helpOpen = signal(false);

  openHelp() {
    this.helpOpen.set(true);
  }

  loadDemo() {
    if (this.svc.loadDemoData()) {
      this.toast.success('Dati di esempio caricati');
    } else {
      this.toast.show('Dati già presenti — nessuna modifica');
    }
  }

  readonly navItems: { id: View; icon: string; label: string }[] = [
    { id: 'panoramica', icon: 'dashboard', label: 'Panoramica' },
    { id: 'dashboard', icon: 'insights', label: 'Dashboard' },
    { id: 'materie', icon: 'menu_book', label: 'Materie' },
    { id: 'classi', icon: 'groups', label: 'Classi' },
    { id: 'programmazioni', icon: 'event_note', label: 'Programmazioni' },
    { id: 'attivita', icon: 'assignment', label: 'Attività' },
    { id: 'materiali', icon: 'folder', label: 'Materiale' },
    { id: 'archivio', icon: 'archive', label: 'Archivio' },
    { id: 'piano', icon: 'auto_awesome', label: 'Piano annuale' },
  ];

  // ── Palette colori ─────────────────────────────────────────────────────

  readonly colori: Colore[] = [
    { key: 'blue', label: 'Blu', hex: '#82b7ff' },
    { key: 'green', label: 'Verde', hex: '#5ee3b4' },
    { key: 'amber', label: 'Ambra', hex: '#ffd869' },
    { key: 'rose', label: 'Rosa', hex: '#ff7aa8' },
    { key: 'purple', label: 'Viola', hex: '#bf92ff' },
    { key: 'cyan', label: 'Ciano', hex: '#56d9ff' },
  ];

  colorHex(key: string): string {
    return this.colori.find((c) => c.key === key)?.hex ?? '#82b7ff';
  }

  colorBg(key: string): string {
    return this.colorHex(key) + '22';
  }

  // ── Etichette ──────────────────────────────────────────────────────────

  readonly tipoProgLabels: Record<TipoProgrammazione, string> = {
    annuale: 'Annuale',
    uda: 'UDA',
    'educazione-civica': 'Ed. Civica',
  };

  readonly tipoAttivitaLabels: Record<TipoAttivita, string> = {
    esercizio: 'Esercizio',
    compito: 'Compito',
    verifica: 'Verifica',
    laboratorio: 'Laboratorio',
  };

  readonly statoAttivitaLabels: Record<StatoAttivita, string> = {
    'da-fare': 'Da fare',
    'in-corso': 'In corso',
    fatto: 'Fatto',
  };

  readonly tipoMaterialeLabels: Record<TipoMateriale, string> = {
    appunti: 'Appunti',
    eserciziario: 'Eserciziario',
    codice: 'Codice',
    link: 'Link',
    pdf: 'PDF',
    altro: 'Altro',
  };

  tipoAttivitaIcon(t: TipoAttivita): string {
    switch (t) {
      case 'compito':
        return 'assignment';
      case 'verifica':
        return 'fact_check';
      case 'laboratorio':
        return 'science';
      default:
        return 'edit_note';
    }
  }

  tipoMaterialeIcon(t: TipoMateriale): string {
    switch (t) {
      case 'eserciziario':
        return 'format_list_bulleted';
      case 'codice':
        return 'code';
      case 'link':
        return 'link';
      case 'pdf':
        return 'picture_as_pdf';
      case 'altro':
        return 'note';
      default:
        return 'description';
    }
  }

  statoClass(s: StatoAttivita): string {
    switch (s) {
      case 'in-corso':
        return 'bg-blue-400/10 text-blue-400';
      case 'fatto':
        return 'bg-green-400/10 text-green-400';
      default:
        return 'bg-amber-400/10 text-amber-400';
    }
  }

  tipoAttivitaClass(t: TipoAttivita): string {
    switch (t) {
      case 'compito':
        return 'bg-purple-400/10 text-purple-300';
      case 'verifica':
        return 'bg-rose-400/10 text-rose-300';
      case 'laboratorio':
        return 'bg-cyan-400/10 text-cyan-300';
      default:
        return 'bg-blue-400/10 text-blue-300';
    }
  }

  tipoMaterialeClass(t: TipoMateriale): string {
    switch (t) {
      case 'eserciziario':
        return 'bg-amber-400/10 text-amber-300';
      case 'codice':
        return 'bg-cyan-400/10 text-cyan-300';
      case 'link':
        return 'bg-blue-400/10 text-blue-300';
      case 'pdf':
        return 'bg-rose-400/10 text-rose-300';
      case 'altro':
        return 'bg-zinc-400/10 text-zinc-300';
      default:
        return 'bg-green-400/10 text-green-300';
    }
  }

  readonly tipoDocumentoLabels: Record<TipoDocumento, string> = {
    scansione: 'Scansione',
    programmazione: 'Programmazione',
    verifica: 'Verifica',
    registro: 'Registro',
    materiale: 'Materiale',
    altro: 'Altro',
  };

  tipoDocumentoIcon(t: TipoDocumento): string {
    switch (t) {
      case 'scansione':
        return 'scanner';
      case 'programmazione':
        return 'event_note';
      case 'verifica':
        return 'fact_check';
      case 'registro':
        return 'table_chart';
      case 'materiale':
        return 'folder';
      default:
        return 'description';
    }
  }

  tipoDocumentoClass(t: TipoDocumento): string {
    switch (t) {
      case 'scansione':
        return 'bg-cyan-400/10 text-cyan-300';
      case 'programmazione':
        return 'bg-blue-400/10 text-blue-300';
      case 'verifica':
        return 'bg-rose-400/10 text-rose-300';
      case 'registro':
        return 'bg-amber-400/10 text-amber-300';
      case 'materiale':
        return 'bg-green-400/10 text-green-300';
      default:
        return 'bg-zinc-400/10 text-zinc-300';
    }
  }

  // ── Form Materia ───────────────────────────────────────────────────────

  readonly materiaModal = signal(false);
  readonly editingMateriaId = signal<number | null>(null);
  readonly mNome = signal('');
  readonly mCodice = signal('');
  readonly mColore = signal('blue');
  readonly mDescrizione = signal('');

  // ── Form Classe ────────────────────────────────────────────────────────

  readonly classeModal = signal(false);
  readonly editingClasseId = signal<number | null>(null);
  readonly cNome = signal('');
  readonly cIndirizzo = signal('Informatica');
  readonly cAnno = signal('');
  readonly cDescrizione = signal('');
  readonly cMaterieIds = signal<number[]>([]);

  // ── Form Programmazione ────────────────────────────────────────────────

  readonly progModal = signal(false);
  readonly editingProgId = signal<number | null>(null);
  readonly cloneSelect = signal('');
  readonly pMateriaId = signal(0);
  readonly pClasseId = signal(0);
  readonly pTipo = signal<TipoProgrammazione>('annuale');
  readonly pTitolo = signal('');
  readonly pObiettivi = signal('');
  readonly pCompetenze = signal('');
  readonly pConoscenze = signal('');
  readonly pAbilita = signal('');
  readonly pPrerequisiti = signal('');
  readonly pMetodologie = signal('');
  readonly pVerifica = signal('');
  readonly pRecupero = signal('');
  readonly pModuli = signal<Modulo[]>([]);
  private moduloSeq = 0;

  // ── Form Attività ──────────────────────────────────────────────────────

  readonly attModal = signal(false);
  readonly editingAttId = signal<number | null>(null);
  readonly aMateriaId = signal(0);
  readonly aClasseId = signal(0);
  readonly aTipo = signal<TipoAttivita>('esercizio');
  readonly aTitolo = signal('');
  readonly aDescrizione = signal('');
  readonly aScadenza = signal('');
  readonly aStato = signal<StatoAttivita>('da-fare');
  readonly aTags = signal('');

  // ── Form Materiale ─────────────────────────────────────────────────────

  readonly matModal = signal(false);
  readonly editingMatId = signal<number | null>(null);
  readonly matMateriaId = signal(0);
  readonly matClasseId = signal(0);
  readonly matTipo = signal<TipoMateriale>('appunti');
  readonly matTitolo = signal('');
  readonly matContenuto = signal('');

  // ── Filtri ─────────────────────────────────────────────────────────────

  readonly progFilterMateria = signal(0);
  readonly progFilterClasse = signal(0);

  readonly attFilterTipo = signal<'tutte' | TipoAttivita>('tutte');
  readonly attFilterStato = signal<'tutti' | StatoAttivita>('tutti');
  readonly attFilterMateria = signal(0);
  readonly attFilterClasse = signal(0);

  readonly matFilterTipo = signal<'tutti' | TipoMateriale>('tutti');
  readonly matFilterMateria = signal(0);
  readonly matFilterClasse = signal(0);

  // ── Piano annuale ──────────────────────────────────────────────────────

  readonly annoInput = signal(this.defaultAnnoScolastico());
  readonly pianoMateriaId = signal(0);
  readonly pianoClasseId = signal(0);
  readonly selectedPianoId = signal<number | null>(null);

  readonly aiModal = signal(false);
  readonly aiContext = signal('');
  readonly aiLoading = signal(false);
  readonly aiError = signal('');

  // ── Archivio documenti ─────────────────────────────────────────────────

  readonly archAnno = signal(this.defaultAnnoScolastico());
  readonly archClasseId = signal(0);
  readonly archMateriaId = signal(0);
  readonly archTipo = signal<'tutti' | TipoDocumento>('tutti');

  readonly docModal = signal(false);
  readonly editingDocId = signal<number | null>(null);
  readonly dAnno = signal('');
  readonly dClasseId = signal(0);
  readonly dMateriaId = signal(0);
  readonly dTipo = signal<TipoDocumento>('scansione');
  readonly dTitolo = signal('');
  readonly dDescrizione = signal('');
  readonly dData = signal('');
  readonly docViewId = signal<number | null>(null);
  readonly docViewUrl = signal<string | null>(null);
  readonly pendingUpload = signal<{
    dataUrl: string;
    fileName: string;
    fileSize: number;
    fileType: string;
  } | null>(null);

  // ── Dashboard ──────────────────────────────────────────────────────────

  readonly dashClasseId = signal(0);
  readonly dashMateriaId = signal(0);

  // ── Dettagli & conferme ────────────────────────────────────────────────

  readonly detailProgId = signal<number | null>(null);
  readonly detailMatId = signal<number | null>(null);

  readonly confirmOpen = signal(false);
  readonly confirmTitle = signal('');
  readonly confirmMessage = signal('');
  private confirmFn: (() => void) | null = null;

  // ── Computed: panoramica ───────────────────────────────────────────────

  readonly overview = computed(() => ({
    materie: this.svc.countMaterie(),
    classi: this.svc.countClassi(),
    programmazioni: this.svc.countProgrammazioni(),
    attivita: this.svc.countAttivita(),
    attivitaAperte: this.svc.attivitaAperte(),
    materiali: this.svc.countMateriali(),
    documenti: this.svc.countDocumenti(),
    piani: this.svc.countPiani(),
  }));

  readonly hasData = computed(
    () =>
      this.svc.countMaterie() > 0 ||
      this.svc.countClassi() > 0 ||
      this.svc.countProgrammazioni() > 0 ||
      this.svc.countAttivita() > 0 ||
      this.svc.countMateriali() > 0 ||
      this.svc.countPiani() > 0 ||
      this.svc.countDocumenti() > 0,
  );

  // ── Computed: liste filtrate ───────────────────────────────────────────

  readonly progFiltrate = computed(() =>
    this.svc
      .programmazioni()
      .filter(
        (p) =>
          (this.progFilterMateria() === 0 || p.materiaId === this.progFilterMateria()) &&
          (this.progFilterClasse() === 0 || p.classeId === this.progFilterClasse()),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  );

  readonly attivitaFiltrate = computed(() =>
    this.svc
      .attivita()
      .filter(
        (a) =>
          (this.attFilterTipo() === 'tutte' || a.tipo === this.attFilterTipo()) &&
          (this.attFilterStato() === 'tutti' || a.stato === this.attFilterStato()) &&
          (this.attFilterMateria() === 0 || a.materiaId === this.attFilterMateria()) &&
          (this.attFilterClasse() === 0 || a.classeId === this.attFilterClasse()),
      )
      .sort((a, b) => this.sortAttivita(a, b)),
  );

  readonly materialiFiltrati = computed(() =>
    this.svc
      .materiali()
      .filter(
        (m) =>
          (this.matFilterTipo() === 'tutti' || m.tipo === this.matFilterTipo()) &&
          (this.matFilterMateria() === 0 || m.materiaId === this.matFilterMateria()) &&
          (this.matFilterClasse() === 0 || m.classeId === this.matFilterClasse()),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  );

  // ── Computed: piano annuale ───────────────────────────────────────────

  readonly periodoOrder = [
    'Settembre',
    'Ottobre',
    'Novembre-Dicembre',
    'Gennaio',
    'Febbraio-Marzo',
    'Aprile',
    'Maggio',
    'Giugno',
    "Tutto l'anno",
  ];

  readonly voceCategoriaLabels: Record<VoceCategoria, string> = {
    programmazione: 'Programmazione',
    classe: 'Classe',
    verifiche: 'Verifiche',
    laboratorio: 'Laboratorio',
    sicurezza: 'Sicurezza',
    collegiali: 'Collegiali',
    inclusione: 'Inclusione',
    altro: 'Altro',
  };

  voceCategoriaClass(c: VoceCategoria): string {
    switch (c) {
      case 'programmazione':
        return 'bg-blue-400/10 text-blue-300';
      case 'classe':
        return 'bg-purple-400/10 text-purple-300';
      case 'verifiche':
        return 'bg-rose-400/10 text-rose-300';
      case 'laboratorio':
        return 'bg-cyan-400/10 text-cyan-300';
      case 'sicurezza':
        return 'bg-amber-400/10 text-amber-300';
      case 'collegiali':
        return 'bg-green-400/10 text-green-300';
      case 'inclusione':
        return 'bg-pink-400/10 text-pink-300';
      default:
        return 'bg-zinc-400/10 text-zinc-300';
    }
  }

  readonly pianiOrdinati = computed(() =>
    [...this.svc.piani()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  );

  readonly selectedPiano = computed<PianoAnnuale | null>(() => {
    const id = this.selectedPianoId();
    if (id !== null) return this.svc.getPiano(id) ?? null;
    return this.pianiOrdinati()[0] ?? null;
  });

  readonly pianoProgress = computed(() => {
    const p = this.selectedPiano();
    if (!p || p.voci.length === 0) return 0;
    const done = p.voci.filter((v) => v.stato === 'fatto').length;
    return Math.round((done / p.voci.length) * 100);
  });

  readonly vociPerPeriodo = computed(() => {
    const p = this.selectedPiano();
    if (!p) return [];
    const groups = new Map<string, VocePiano[]>();
    for (const v of p.voci) {
      const arr = groups.get(v.periodo) ?? [];
      arr.push(v);
      groups.set(v.periodo, arr);
    }
    const rank = (periodo: string) => {
      const i = this.periodoOrder.indexOf(periodo);
      return i === -1 ? 999 : i;
    };
    return [...groups.entries()]
      .map(([periodo, voci]) => ({ periodo, voci }))
      .sort((a, b) => rank(a.periodo) - rank(b.periodo));
  });

  generateTemplatePiano() {
    const anno = this.annoInput().trim() || this.defaultAnnoScolastico();
    const piano = this.svc.addPiano(
      this.svc.buildTemplatePiano(anno, this.pianoMateriaId(), this.pianoClasseId()),
    );
    this.selectedPianoId.set(piano.id);
    this.toast.success(`Piano A041 generato: ${piano.voci.length} voci`);
  }

  deletePiano(p: PianoAnnuale) {
    this.openConfirm('Elimina piano', `Eliminare "${p.titolo}"?`, () => {
      this.svc.deletePiano(p.id);
      if (this.selectedPianoId() === p.id) this.selectedPianoId.set(null);
      this.toast.show('Piano eliminato');
    });
  }

  cycleVoce(p: PianoAnnuale, v: VocePiano) {
    this.svc.cycleVoceStato(p.id, v.id);
  }

  deleteVoce(p: PianoAnnuale, v: VocePiano) {
    this.svc.deleteVoce(p.id, v.id);
  }

  openAiModal() {
    const materia = this.svc.getMateria(this.pianoMateriaId());
    const classe = this.svc.getClasse(this.pianoClasseId());
    this.aiContext.set(
      `Anno scolastico: ${this.annoInput() || this.defaultAnnoScolastico()}.` +
        (materia ? ` Materia: ${materia.nome}.` : '') +
        (classe ? ` Classe: ${classe.nome}.` : '') +
        ` Materie: ${
          this.svc
            .materie()
            .map((m) => m.nome)
            .join(', ') || 'da indicare'
        }.` +
        ` Classi: ${
          this.svc
            .classi()
            .map((c) => c.nome)
            .join(', ') || 'da indicare'
        }.`,
    );
    this.aiError.set('');
    this.aiModal.set(true);
  }

  async generateAiPiano() {
    if (this.aiLoading()) return;
    if (!this.llm.isReady()) {
      this.aiError.set('Carica prima il modello AI (assistente), oppure usa il piano A041.');
      return;
    }
    this.aiLoading.set(true);
    this.aiError.set('');
    try {
      let full = '';
      await this.llm.generate(SYSTEM_PIANO, this.aiContext(), [], (_, _done, text) => {
        full = text;
      });
      const data = this.jsonParser.parseObject<{ titolo?: string; voci?: unknown[] }>(full);
      const voci: VocePiano[] = (data?.voci ?? [])
        .filter((v: any) => v && typeof v.titolo === 'string' && v.titolo.trim())
        .map((v: any, i: number) => ({
          id: i + 1,
          categoria: this.normalizeCategoria(v.categoria),
          periodo: this.normalizePeriodo(v.periodo),
          titolo: v.titolo.trim(),
          note: typeof v.note === 'string' ? v.note.trim() : '',
          ...(v.scadenza ? { scadenza: String(v.scadenza) } : {}),
          stato: 'da-fare' as StatoVoce,
        }));
      if (!voci.length) throw new Error('Risposta senza voci valide');
      const anno = this.annoInput().trim() || this.defaultAnnoScolastico();
      const piano = this.svc.addPiano({
        annoScolastico: anno,
        titolo: data?.titolo?.trim() || `Piano AI ${anno}`,
        materiaId: this.pianoMateriaId(),
        classeId: this.pianoClasseId(),
        voci,
      });
      this.selectedPianoId.set(piano.id);
      this.aiModal.set(false);
      this.toast.success(`Piano AI generato: ${voci.length} voci`);
    } catch (e: unknown) {
      this.aiError.set((e as { message?: string })?.message || 'Generazione non riuscita');
    } finally {
      this.aiLoading.set(false);
    }
  }

  private normalizeCategoria(v: unknown): VoceCategoria {
    const s = (typeof v === 'string' ? v : '').trim().toLowerCase();
    const map: Record<string, VoceCategoria> = {
      programmazione: 'programmazione',
      programmaz: 'programmazione',
      didattica: 'programmazione',
      classe: 'classe',
      'gestione classe': 'classe',
      verifica: 'verifiche',
      verifiche: 'verifiche',
      valutazione: 'verifiche',
      valutazioni: 'verifiche',
      laboratorio: 'laboratorio',
      laboratori: 'laboratorio',
      sicurezza: 'sicurezza',
      collegiale: 'collegiali',
      collegiali: 'collegiali',
      scrutini: 'collegiali',
      consiglio: 'collegiali',
      inclusione: 'inclusione',
      bes: 'inclusione',
      dsa: 'inclusione',
      pdp: 'inclusione',
      pei: 'inclusione',
      altro: 'altro',
    };
    return map[s] ?? 'altro';
  }

  private normalizePeriodo(v: unknown): string {
    const s = (typeof v === 'string' ? v : '').trim().toLowerCase();
    const map: Record<string, string> = {
      settembre: 'Settembre',
      ottobre: 'Ottobre',
      novembre: 'Novembre-Dicembre',
      dicembre: 'Novembre-Dicembre',
      'novembre-dicembre': 'Novembre-Dicembre',
      gennaio: 'Gennaio',
      febbraio: 'Febbraio-Marzo',
      marzo: 'Febbraio-Marzo',
      'febbraio-marzo': 'Febbraio-Marzo',
      aprile: 'Aprile',
      maggio: 'Maggio',
      giugno: 'Giugno',
      "tutto l'anno": "Tutto l'anno",
      'tutto lanno': "Tutto l'anno",
      'intero anno': "Tutto l'anno",
      annuale: "Tutto l'anno",
    };
    return map[s] ?? (typeof v === 'string' && v.trim() ? v.trim() : "Tutto l'anno");
  }

  // ── Archivio: filtri e azioni ─────────────────────────────────────────

  readonly documentiFiltrati = computed(() =>
    this.svc
      .documenti()
      .filter(
        (d) =>
          (this.archAnno() === '' || d.annoScolastico === this.archAnno()) &&
          (this.archClasseId() === 0 || d.classeId === this.archClasseId()) &&
          (this.archMateriaId() === 0 || d.materiaId === this.archMateriaId()) &&
          (this.archTipo() === 'tutti' || d.tipo === this.archTipo()),
      )
      .sort((a, b) => {
        const da = a.data ?? a.createdAt.slice(0, 10);
        const db = b.data ?? b.createdAt.slice(0, 10);
        return da < db ? 1 : -1;
      }),
  );

  readonly anniScolastici = computed(() => {
    const set = new Set<string>();
    for (const d of this.svc.documenti()) if (d.annoScolastico) set.add(d.annoScolastico);
    for (const p of this.svc.piani()) if (p.annoScolastico) set.add(p.annoScolastico);
    for (const c of this.svc.classi()) if (c.annoScolastico) set.add(c.annoScolastico);
    return [...set].sort().reverse();
  });

  readonly archivioProgrammazioni = computed(() =>
    this.svc.documenti().filter((d) => d.tipo === 'programmazione'),
  );

  openDocNew() {
    this.editingDocId.set(null);
    this.pendingUpload.set(null);
    this.dAnno.set(this.archAnno() || this.defaultAnnoScolastico());
    this.dClasseId.set(this.archClasseId());
    this.dMateriaId.set(this.archMateriaId());
    this.dTipo.set('scansione');
    this.dTitolo.set('');
    this.dDescrizione.set('');
    this.dData.set('');
    this.docModal.set(true);
  }

  openDocEdit(d: Documento) {
    this.editingDocId.set(d.id);
    this.pendingUpload.set(null);
    this.dAnno.set(d.annoScolastico);
    this.dClasseId.set(d.classeId);
    this.dMateriaId.set(d.materiaId);
    this.dTipo.set(d.tipo);
    this.dTitolo.set(d.titolo);
    this.dDescrizione.set(d.descrizione);
    this.dData.set(d.data ?? '');
    this.docModal.set(true);
  }

  closeDocModal() {
    this.docModal.set(false);
    this.pendingUpload.set(null);
  }

  async saveDoc() {
    const titolo = this.dTitolo().trim();
    if (!titolo) {
      this.toast.show('Inserisci un titolo per il documento');
      return;
    }
    const upload = this.pendingUpload();
    const data = {
      annoScolastico: this.dAnno().trim() || this.defaultAnnoScolastico(),
      classeId: this.dClasseId(),
      materiaId: this.dMateriaId(),
      tipo: this.dTipo(),
      titolo,
      descrizione: this.dDescrizione().trim(),
      ...(this.dData() ? { data: this.dData() } : {}),
      ...(upload
        ? {
            fileName: upload.fileName,
            fileSize: upload.fileSize,
            fileType: upload.fileType,
            hasFile: true,
          }
        : {}),
    };
    if (this.editingDocId() !== null) {
      this.svc.updateDocumento(this.editingDocId()!, data);
      this.toast.success('Documento aggiornato');
    } else {
      const d = this.svc.addDocumento(data);
      if (upload) await this.files.put(String(d.id), upload.dataUrl);
      this.toast.success('Documento archiviato');
    }
    this.pendingUpload.set(null);
    this.docModal.set(false);
  }

  askDeleteDoc(d: Documento) {
    this.openConfirm('Elimina documento', `Eliminare "${d.titolo}"?`, () => {
      this.svc.deleteDocumento(d.id);
      if (d.hasFile) void this.files.remove(String(d.id));
      this.toast.show('Documento eliminato');
    });
  }

  async uploadFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      this.toast.error('File troppo grande (max 8 MB)');
      input.value = '';
      return;
    }
    try {
      const dataUrl = await this.fileToDataUrl(file);
      let testo = '';
      try {
        testo = await this.textProc.extractTextFromFile(file);
      } catch {
        /* formato non estraibile (immagini, zip, …) */
      }

      const materiaId = this.detectMateriaFromText(testo, file.name) || this.archMateriaId();
      const classeId = this.detectClasseFromText(testo, file.name) || this.archClasseId();
      const dataDoc = this.detectDataFromText(testo, file.name);

      this.editingDocId.set(null);
      this.dAnno.set(this.archAnno() || this.defaultAnnoScolastico());
      this.dClasseId.set(classeId);
      this.dMateriaId.set(materiaId);
      this.dTipo.set(this.guessTipo(file, testo));
      this.dTitolo.set(file.name.replace(/\.[^.]+$/, ''));
      this.dDescrizione.set('');
      this.dData.set(dataDoc);
      this.pendingUpload.set({
        dataUrl,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
      });
      this.docModal.set(true);

      const rilevati: string[] = [];
      if (materiaId) rilevati.push(`materia: ${this.svc.nomeMateria(materiaId)}`);
      if (classeId) rilevati.push(`classe: ${this.svc.nomeClasse(classeId)}`);
      if (dataDoc) rilevati.push(`data: ${this.formatDate(dataDoc)}`);
      this.toast.show(
        rilevati.length
          ? `Metadati rilevati — ${rilevati.join(', ')}. Controlla e salva.`
          : 'Apri il modulo per completare i metadati.',
      );
    } catch {
      this.toast.error('Caricamento non riuscito');
    }
    input.value = '';
  }

  private fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  private guessTipo(file: File, testo = ''): TipoDocumento {
    const h = (file.name + ' ' + testo).toLowerCase();
    if (/programm/i.test(h)) return 'programmazione';
    if (/verifica|compito|test|prova/i.test(h)) return 'verifica';
    if (/registro|verbale/i.test(h)) return 'registro';
    if (/scansione|scan/i.test(h)) return 'scansione';
    return 'materiale';
  }

  private norm(s: string): string {
    return (s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  detectMateriaFromText(testo: string, fileName = ''): number {
    const h = this.norm(testo + ' ' + fileName);
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hasWord = (w: string) => new RegExp(`\\b${esc(w)}\\b`, 'i').test(h);
    for (const m of this.svc.materie()) {
      for (const needle of [m.nome, m.codice]) {
        if (needle && hasWord(this.norm(needle))) return m.id;
      }
    }
    const synonyms: Record<string, string> = {
      informatica: 'informatica',
      'sistemi e reti': 'sistemi e reti',
      sistemi: 'sistemi e reti',
      gpoi: 'gpoi',
      'gestione progetto': 'gpoi',
      tpsit: 'tpsit',
      telecomunicazioni: 'telecomunicazioni',
      matematica: 'matematica',
      inglese: 'inglese',
    };
    for (const [kw, target] of Object.entries(synonyms)) {
      if (hasWord(kw)) {
        const m = this.svc.materie().find((x) => this.norm(x.nome) === target);
        if (m) return m.id;
      }
    }
    return 0;
  }

  detectClasseFromText(testo: string, fileName = ''): number {
    const s = testo + ' ' + fileName;
    const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5 };
    const candidates: string[] = [];
    const re = /\b(?:classe\s+)?(IV|III|II|I|V|[1-5])\s*([A-Za-z])\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      const num = roman[m[1].toUpperCase()] ?? parseInt(m[1], 10);
      if (num >= 1 && num <= 5) candidates.push(`${num}${m[2].toUpperCase()}`);
    }
    const normClasse = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (const name of candidates) {
      const c = this.svc.classi().find((cl) => normClasse(cl.nome) === normClasse(name));
      if (c) return c.id;
    }
    for (const cl of this.svc.classi()) {
      if (cl.nome && s.toUpperCase().includes(cl.nome.toUpperCase())) return cl.id;
    }
    return 0;
  }

  detectDataFromText(testo: string, fileName = ''): string {
    const s = testo + ' ' + fileName;
    const pad = (n: string) => (n.length === 1 ? '0' + n : n);
    let m = s.match(/20\d{2}[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])/);
    if (m) return m[0].replace(/\//g, '-');
    m = s.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
    if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    const mesi: Record<string, number> = {
      gennaio: 1,
      febbraio: 2,
      marzo: 3,
      aprile: 4,
      maggio: 5,
      giugno: 6,
      luglio: 7,
      agosto: 8,
      settembre: 9,
      ottobre: 10,
      novembre: 11,
      dicembre: 12,
    };
    m = s.match(
      /\b(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)[a-z]*\s*(20\d{2})\b/i,
    );
    if (m) return `${m[3]}-${pad(String(mesi[m[2].toLowerCase()]))}-${pad(m[1])}`;
    m = s.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return '';
  }

  async openDocView(d: Documento) {
    this.docViewId.set(d.id);
    this.docViewUrl.set(null);
    if (d.hasFile) {
      try {
        this.docViewUrl.set(await this.files.get(String(d.id)));
      } catch {
        /* ignore */
      }
    }
  }

  // ── Dashboard: classe + disciplina ─────────────────────────────────────

  nomeDiscipline(classeId: number): string {
    const c = this.svc.getClasse(classeId);
    if (!c || !c.materieIds?.length) return '';
    return c.materieIds
      .map((id) => this.svc.nomeMateria(id))
      .filter(Boolean)
      .join(', ');
  }

  readonly dashboardStats = computed(() => {
    const c = this.dashClasseId();
    const m = this.dashMateriaId();
    const doc = (d: Documento) => (c === 0 || d.classeId === c) && (m === 0 || d.materiaId === m);
    const prog = (p: Programmazione) =>
      (c === 0 || p.classeId === c) && (m === 0 || p.materiaId === m);
    const att = (a: Attivita) => (c === 0 || a.classeId === c) && (m === 0 || a.materiaId === m);
    const mat = (x: Materiale) => (c === 0 || x.classeId === c) && (m === 0 || x.materiaId === m);
    const attivita = this.svc.attivita().filter(att);
    return {
      documenti: this.svc.documenti().filter(doc).length,
      programmazioni: this.svc.programmazioni().filter(prog).length,
      attivita: attivita.length,
      attivitaAperte: attivita.filter((a) => a.stato !== 'fatto').length,
      materiali: this.svc.materiali().filter(mat).length,
    };
  });

  readonly percorsoEntries = computed(() => {
    const c = this.dashClasseId();
    const m = this.dashMateriaId();
    const entries: { id: string; kind: string; label: string; sub: string; date: string }[] = [];

    for (const d of this.svc.documenti()) {
      if ((c && d.classeId !== c) || (m && d.materiaId !== m)) continue;
      entries.push({
        id: 'doc-' + d.id,
        kind: 'documento',
        label: d.titolo,
        sub: this.tipoDocumentoLabels[d.tipo],
        date: d.data ?? d.createdAt.slice(0, 10),
      });
    }
    for (const p of this.svc.programmazioni()) {
      if ((c && p.classeId !== c) || (m && p.materiaId !== m)) continue;
      entries.push({
        id: 'prog-' + p.id,
        kind: 'programmazione',
        label: p.titolo,
        sub: `${this.svc.nomeMateria(p.materiaId)} · ${this.svc.nomeClasse(p.classeId)}`,
        date: p.createdAt.slice(0, 10),
      });
    }
    for (const a of this.svc.attivita()) {
      if ((c && a.classeId !== c) || (m && a.materiaId !== m)) continue;
      if (!a.scadenza) continue;
      entries.push({
        id: 'att-' + a.id,
        kind: 'attivita',
        label: a.titolo,
        sub: this.tipoAttivitaLabels[a.tipo],
        date: a.scadenza,
      });
    }

    const months = new Map<string, typeof entries>();
    for (const e of entries) {
      const key = e.date.slice(0, 7);
      const arr = months.get(key) ?? [];
      arr.push(e);
      months.set(key, arr);
    }
    return [...months.entries()]
      .map(([key, items]) => ({
        key,
        label: this.monthLabel(key),
        items: items.sort((a, b) => (a.date < b.date ? -1 : 1)),
      }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  });

  monthLabel(key: string): string {
    const parts = key.split('-').map(Number);
    const names = [
      'Gennaio',
      'Febbraio',
      'Marzo',
      'Aprile',
      'Maggio',
      'Giugno',
      'Luglio',
      'Agosto',
      'Settembre',
      'Ottobre',
      'Novembre',
      'Dicembre',
    ];
    return `${names[(parts[1] || 1) - 1]} ${parts[0]}`;
  }

  percorsoKindIcon(kind: string): string {
    switch (kind) {
      case 'documento':
        return 'description';
      case 'programmazione':
        return 'event_note';
      case 'attivita':
        return 'assignment';
      default:
        return 'circle';
    }
  }

  // ── Conteggi collegati per le card ────────────────────────────────────

  countProgForMateria(id: number): number {
    return this.svc.programmazioni().filter((p) => p.materiaId === id).length;
  }

  countAttForMateria(id: number): number {
    return this.svc.attivita().filter((a) => a.materiaId === id).length;
  }

  countMatForMateria(id: number): number {
    return this.svc.materiali().filter((m) => m.materiaId === id).length;
  }

  countProgForClasse(id: number): number {
    return this.svc.programmazioni().filter((p) => p.classeId === id).length;
  }

  countAttForClasse(id: number): number {
    return this.svc.attivita().filter((a) => a.classeId === id).length;
  }

  countMatForClasse(id: number): number {
    return this.svc.materiali().filter((m) => m.classeId === id).length;
  }

  private sortAttivita(a: Attivita, b: Attivita): number {
    if ((a.stato === 'fatto') !== (b.stato === 'fatto')) return a.stato === 'fatto' ? 1 : -1;
    const sa = a.scadenza ?? '9999';
    const sb = b.scadenza ?? '9999';
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }

  // ── Materie: azioni ────────────────────────────────────────────────────

  openMateriaNew() {
    this.editingMateriaId.set(null);
    this.mNome.set('');
    this.mCodice.set('');
    this.mColore.set('blue');
    this.mDescrizione.set('');
    this.materiaModal.set(true);
  }

  openMateriaEdit(m: Materia) {
    this.editingMateriaId.set(m.id);
    this.mNome.set(m.nome);
    this.mCodice.set(m.codice);
    this.mColore.set(m.colore);
    this.mDescrizione.set(m.descrizione);
    this.materiaModal.set(true);
  }

  saveMateria() {
    const nome = this.mNome().trim();
    if (!nome) {
      this.toast.show('Inserisci il nome della materia');
      return;
    }
    const data = {
      nome,
      codice: this.mCodice().trim().toUpperCase(),
      colore: this.mColore(),
      descrizione: this.mDescrizione().trim(),
    };
    if (this.editingMateriaId() !== null) {
      this.svc.updateMateria(this.editingMateriaId()!, data);
      this.toast.success('Materia aggiornata');
    } else {
      this.svc.addMateria(data);
      this.toast.success('Materia creata');
    }
    this.materiaModal.set(false);
  }

  seedMaterieA041() {
    const nomi = [
      { nome: 'Informatica', codice: 'INF', colore: 'blue' },
      { nome: 'Sistemi e Reti', codice: 'SRE', colore: 'cyan' },
      { nome: 'TPSIT', codice: 'TPS', colore: 'purple' },
      { nome: 'Telecomunicazioni', codice: 'TLC', colore: 'amber' },
    ];
    const esistenti = new Set(this.svc.materie().map((m) => m.nome.toLowerCase()));
    let added = 0;
    for (const n of nomi) {
      if (esistenti.has(n.nome.toLowerCase())) continue;
      this.svc.addMateria({ ...n, descrizione: '' });
      added++;
    }
    this.toast.show(added ? `Aggiunte ${added} materie A041` : 'Materie A041 già presenti');
  }

  askDeleteMateria(m: Materia) {
    const linked =
      this.svc.programmazioni().filter((p) => p.materiaId === m.id).length +
      this.svc.attivita().filter((a) => a.materiaId === m.id).length +
      this.svc.materiali().filter((x) => x.materiaId === m.id).length;
    this.openConfirm(
      'Elimina materia',
      `Eliminare "${m.nome}"?${
        linked ? ` Verranno rimossi anche ${linked} elementi collegati.` : ''
      }`,
      () => {
        this.svc.deleteMateria(m.id);
        this.toast.show('Materia eliminata');
      },
    );
  }

  // ── Classi: azioni ─────────────────────────────────────────────────────

  openClasseNew() {
    this.editingClasseId.set(null);
    this.cNome.set('');
    this.cIndirizzo.set('Informatica');
    this.cAnno.set(this.defaultAnnoScolastico());
    this.cDescrizione.set('');
    this.cMaterieIds.set([]);
    this.classeModal.set(true);
  }

  openClasseEdit(c: Classe) {
    this.editingClasseId.set(c.id);
    this.cNome.set(c.nome);
    this.cIndirizzo.set(c.indirizzo);
    this.cAnno.set(c.annoScolastico);
    this.cDescrizione.set(c.descrizione);
    this.cMaterieIds.set([...(c.materieIds ?? [])]);
    this.classeModal.set(true);
  }

  toggleClasseMateria(id: number) {
    this.cMaterieIds.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  }

  saveClasse() {
    const nome = this.cNome().trim();
    if (!nome) {
      this.toast.show('Inserisci il nome della classe');
      return;
    }
    const data = {
      nome,
      indirizzo: this.cIndirizzo().trim(),
      annoScolastico: this.cAnno().trim(),
      descrizione: this.cDescrizione().trim(),
      materieIds: this.cMaterieIds(),
    };
    if (this.editingClasseId() !== null) {
      this.svc.updateClasse(this.editingClasseId()!, data);
      this.toast.success('Classe aggiornata');
    } else {
      this.svc.addClasse(data);
      this.toast.success('Classe creata');
    }
    this.classeModal.set(false);
  }

  askDeleteClasse(c: Classe) {
    const linked =
      this.svc.programmazioni().filter((p) => p.classeId === c.id).length +
      this.svc.attivita().filter((a) => a.classeId === c.id).length +
      this.svc.materiali().filter((x) => x.classeId === c.id).length;
    this.openConfirm(
      'Elimina classe',
      `Eliminare la classe "${c.nome}"?${
        linked ? ` Verranno rimossi anche ${linked} elementi collegati.` : ''
      }`,
      () => {
        this.svc.deleteClasse(c.id);
        this.toast.show('Classe eliminata');
      },
    );
  }

  // ── Programmazioni: azioni ─────────────────────────────────────────────

  openProgNew() {
    this.editingProgId.set(null);
    this.pMateriaId.set(this.svc.materie()[0]?.id ?? 0);
    this.pClasseId.set(this.svc.classi()[0]?.id ?? 0);
    this.pTipo.set('annuale');
    this.pTitolo.set('');
    this.pObiettivi.set('');
    this.pCompetenze.set('');
    this.pConoscenze.set('');
    this.pAbilita.set('');
    this.pPrerequisiti.set('');
    this.pMetodologie.set('');
    this.pVerifica.set('');
    this.pRecupero.set('');
    this.pModuli.set([]);
    this.moduloSeq = 0;
    this.progModal.set(true);
  }

  openProgEdit(p: Programmazione) {
    this.setProgForm(p, true, p.titolo);
  }

  cloneProg(p: Programmazione) {
    this.setProgForm(p, false, `${p.titolo} (copia)`);
    this.toast.show('Programmazione clonata: modifica e salva');
  }

  onCloneSelect(key: string) {
    if (!key) return;
    this.cloneSelect.set('');
    const [kind, idStr] = key.split(':');
    const id = Number(idStr);
    if (kind === 'prog') {
      const p = this.svc.getProgrammazione(id);
      if (p) this.setProgForm(p, false, `${p.titolo} (copia)`);
    } else if (kind === 'arch') {
      const d = this.svc.documenti().find((x) => x.id === id);
      if (d) void this.cloneFromArchivio(d);
    }
  }

  private setProgForm(p: Programmazione, editing: boolean, titolo: string) {
    this.editingProgId.set(editing ? p.id : null);
    this.pMateriaId.set(p.materiaId);
    this.pClasseId.set(p.classeId);
    this.pTipo.set(p.tipo);
    this.pTitolo.set(titolo);
    this.pObiettivi.set(p.obiettivi);
    this.pCompetenze.set(p.competenze);
    this.pConoscenze.set(p.conoscenze);
    this.pAbilita.set(p.abilita);
    this.pPrerequisiti.set(p.prerequisiti);
    this.pMetodologie.set(p.metodologie);
    this.pVerifica.set(p.verifica);
    this.pRecupero.set(p.recupero);
    this.pModuli.set(p.moduli.map((m) => ({ ...m })));
    this.moduloSeq = p.moduli.reduce((max, m) => Math.max(max, m.id), 0);
    this.progModal.set(true);
  }

  async cloneFromArchivio(d: Documento) {
    this.editingProgId.set(null);
    this.pMateriaId.set(d.materiaId);
    this.pClasseId.set(d.classeId);
    this.pTipo.set('annuale');
    this.pTitolo.set(d.titolo || `Programmazione ${d.annoScolastico}`);
    let testo = '';
    if (d.hasFile) {
      try {
        const url = await this.files.get(String(d.id));
        if (url) {
          const file = await this.dataUrlToFile(url, d.fileName ?? 'doc', d.fileType ?? '');
          testo = await this.textProc.extractTextFromFile(file);
        }
      } catch {
        /* estrazione non riuscita */
      }
    }
    const parsed = this.parseProgrammazioneTesto(testo);
    this.pObiettivi.set(
      parsed.obiettivi ||
        (testo
          ? ''
          : `Clonato da archivio ${d.annoScolastico} — documento senza contenuto estraibile (${d.fileName ?? 'file'}). Compila i campi.`),
    );
    this.pCompetenze.set(parsed.competenze);
    this.pConoscenze.set(parsed.conoscenze);
    this.pAbilita.set(parsed.abilita);
    this.pPrerequisiti.set(parsed.prerequisiti);
    this.pMetodologie.set(parsed.metodologie);
    this.pVerifica.set(parsed.verifica);
    this.pRecupero.set(parsed.recupero);
    this.pModuli.set(parsed.moduli);
    this.moduloSeq = parsed.moduli.reduce((max, m) => Math.max(max, m.id), 0);
    this.progModal.set(true);
    this.toast.show(
      testo
        ? 'Programmazione clonata dall\u2019archivio'
        : 'Metadati archivio importati: compila i campi',
    );
  }

  private async dataUrlToFile(dataUrl: string, name: string, type: string): Promise<File> {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], name, { type });
  }

  private parseProgrammazioneTesto(testo: string): {
    obiettivi: string;
    competenze: string;
    conoscenze: string;
    abilita: string;
    prerequisiti: string;
    metodologie: string;
    verifica: string;
    recupero: string;
    moduli: Modulo[];
  } {
    const out = {
      obiettivi: '',
      competenze: '',
      conoscenze: '',
      abilita: '',
      prerequisiti: '',
      metodologie: '',
      verifica: '',
      recupero: '',
      moduli: [] as Modulo[],
    };
    const lines = testo
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const markers = [
      { field: 'prerequisiti', re: /^analisi situazione di partenza/i },
      { field: 'obiettivi', re: /^finalità della disciplina/i },
      { field: 'competenze', re: /^competenze sviluppate/i },
      { field: 'metodologie', re: /^metodologie$/i },
      { field: 'mezzi', re: /^mezzi, strumenti e ambienti/i },
      { field: 'verifica', re: /^verifiche$/i },
      { field: 'recupero', re: /^strategie di recupero/i },
    ];
    const found: { field: string; idx: number }[] = [];
    for (const m of markers) {
      const idx = lines.findIndex((l) => m.re.test(l));
      if (idx >= 0) found.push({ field: m.field, idx });
    }
    found.sort((a, b) => a.idx - b.idx);
    const range = (from: number, to: number) =>
      lines
        .slice(from + 1, to)
        .join('\n')
        .trim();
    for (let i = 0; i < found.length; i++) {
      const cur = found[i];
      const next = found[i + 1];
      const txt = range(cur.idx, next ? next.idx : lines.length);
      if (cur.field === 'prerequisiti') out.prerequisiti = this.clip(txt);
      else if (cur.field === 'obiettivi') out.obiettivi = this.clip(txt);
      else if (cur.field === 'competenze') out.competenze = this.clip(txt);
      else if (cur.field === 'metodologie') out.metodologie = this.clip(txt);
      else if (cur.field === 'mezzi')
        out.metodologie += `\n\nMezzi, strumenti e ambienti:\n${this.clip(txt)}`;
      else if (cur.field === 'verifica') out.verifica = this.clip(txt);
      else if (cur.field === 'recupero')
        out.recupero = this.clip(txt.replace(/\nIl Docente[\s\S]*$/i, '').trim());
    }
    for (let i = 0; i < lines.length; i++) {
      if (/^modulo\s+\d+/i.test(lines[i])) {
        const titolo = (lines[i + 1] || '').replace(/^[-–—]\s*/, '').trim();
        if (titolo) out.moduli.push({ id: out.moduli.length + 1, titolo, unita: '' });
      }
    }
    return out;
  }

  private clip(s: string, n = 2000): string {
    return s && s.length > n ? s.slice(0, n) + '\u2026' : s || '';
  }

  saveProg() {
    if (!this.pMateriaId() || !this.pClasseId()) {
      this.toast.show('Seleziona materia e classe');
      return;
    }
    if (!this.pTitolo().trim()) {
      this.toast.show('Inserisci un titolo per la programmazione');
      return;
    }
    const data = {
      materiaId: this.pMateriaId(),
      classeId: this.pClasseId(),
      tipo: this.pTipo(),
      titolo: this.pTitolo().trim(),
      obiettivi: this.pObiettivi().trim(),
      competenze: this.pCompetenze().trim(),
      conoscenze: this.pConoscenze().trim(),
      abilita: this.pAbilita().trim(),
      prerequisiti: this.pPrerequisiti().trim(),
      metodologie: this.pMetodologie().trim(),
      verifica: this.pVerifica().trim(),
      recupero: this.pRecupero().trim(),
      moduli: this.pModuli().filter((m) => m.titolo.trim()),
    };
    if (this.editingProgId() !== null) {
      this.svc.updateProgrammazione(this.editingProgId()!, data);
      this.toast.success('Programmazione aggiornata');
    } else {
      this.svc.addProgrammazione(data);
      this.toast.success('Programmazione creata');
    }
    this.progModal.set(false);
  }

  askDeleteProg(p: Programmazione) {
    this.openConfirm('Elimina programmazione', `Eliminare "${p.titolo}"?`, () => {
      this.svc.deleteProgrammazione(p.id);
      this.toast.show('Programmazione eliminata');
    });
  }

  openProgDetail(p: Programmazione) {
    this.detailProgId.set(p.id);
  }

  addModulo() {
    this.pModuli.update((l) => [...l, { id: ++this.moduloSeq, titolo: '', unita: '' }]);
  }

  removeModulo(id: number) {
    this.pModuli.update((l) => l.filter((m) => m.id !== id));
  }

  setModuloTitolo(id: number, value: string) {
    this.pModuli.update((l) => l.map((m) => (m.id === id ? { ...m, titolo: value } : m)));
  }

  setModuloUnita(id: number, value: string) {
    this.pModuli.update((l) => l.map((m) => (m.id === id ? { ...m, unita: value } : m)));
  }

  // ── Attività: azioni ───────────────────────────────────────────────────

  openAttNew() {
    this.editingAttId.set(null);
    this.aMateriaId.set(this.svc.materie()[0]?.id ?? 0);
    this.aClasseId.set(this.svc.classi()[0]?.id ?? 0);
    this.aTipo.set('esercizio');
    this.aTitolo.set('');
    this.aDescrizione.set('');
    this.aScadenza.set('');
    this.aStato.set('da-fare');
    this.aTags.set('');
    this.attModal.set(true);
  }

  openAttEdit(a: Attivita) {
    this.editingAttId.set(a.id);
    this.aMateriaId.set(a.materiaId);
    this.aClasseId.set(a.classeId);
    this.aTipo.set(a.tipo);
    this.aTitolo.set(a.titolo);
    this.aDescrizione.set(a.descrizione);
    this.aScadenza.set(a.scadenza ?? '');
    this.aStato.set(a.stato);
    this.aTags.set(a.tags.join(', '));
    this.attModal.set(true);
  }

  saveAtt() {
    if (!this.aMateriaId() || !this.aClasseId()) {
      this.toast.show('Seleziona materia e classe');
      return;
    }
    if (!this.aTitolo().trim()) {
      this.toast.show('Inserisci un titolo per l\u2019attività');
      return;
    }
    const tags = this.aTags()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const data = {
      materiaId: this.aMateriaId(),
      classeId: this.aClasseId(),
      tipo: this.aTipo(),
      titolo: this.aTitolo().trim(),
      descrizione: this.aDescrizione().trim(),
      ...(this.aScadenza() ? { scadenza: this.aScadenza() } : {}),
      stato: this.aStato(),
      tags,
    };
    if (this.editingAttId() !== null) {
      this.svc.updateAttivita(this.editingAttId()!, data);
      this.toast.success('Attività aggiornata');
    } else {
      this.svc.addAttivita(data);
      this.toast.success('Attività creata');
    }
    this.attModal.set(false);
  }

  askDeleteAtt(a: Attivita) {
    this.openConfirm('Elimina attività', `Eliminare "${a.titolo}"?`, () => {
      this.svc.deleteAttivita(a.id);
      this.toast.show('Attività eliminata');
    });
  }

  cycleStato(a: Attivita) {
    const order: StatoAttivita[] = ['da-fare', 'in-corso', 'fatto'];
    const next = order[(order.indexOf(a.stato) + 1) % order.length];
    this.svc.setStatoAttivita(a.id, next);
  }

  // ── Materiale: azioni ──────────────────────────────────────────────────

  openMatNew() {
    this.editingMatId.set(null);
    this.matMateriaId.set(this.svc.materie()[0]?.id ?? 0);
    this.matClasseId.set(this.svc.classi()[0]?.id ?? 0);
    this.matTipo.set('appunti');
    this.matTitolo.set('');
    this.matContenuto.set('');
    this.matModal.set(true);
  }

  openMatEdit(m: Materiale) {
    this.editingMatId.set(m.id);
    this.matMateriaId.set(m.materiaId);
    this.matClasseId.set(m.classeId);
    this.matTipo.set(m.tipo);
    this.matTitolo.set(m.titolo);
    this.matContenuto.set(m.contenuto);
    this.matModal.set(true);
  }

  saveMat() {
    if (!this.matMateriaId() || !this.matClasseId()) {
      this.toast.show('Seleziona materia e classe');
      return;
    }
    if (!this.matTitolo().trim()) {
      this.toast.show('Inserisci un titolo per il materiale');
      return;
    }
    const data = {
      materiaId: this.matMateriaId(),
      classeId: this.matClasseId(),
      tipo: this.matTipo(),
      titolo: this.matTitolo().trim(),
      contenuto: this.matContenuto().trim(),
    };
    if (this.editingMatId() !== null) {
      this.svc.updateMateriale(this.editingMatId()!, data);
      this.toast.success('Materiale aggiornato');
    } else {
      this.svc.addMateriale(data);
      this.toast.success('Materiale salvato');
    }
    this.matModal.set(false);
  }

  askDeleteMat(m: Materiale) {
    this.openConfirm('Elimina materiale', `Eliminare "${m.titolo}"?`, () => {
      this.svc.deleteMateriale(m.id);
      this.toast.show('Materiale eliminato');
    });
  }

  openMatDetail(m: Materiale) {
    this.detailMatId.set(m.id);
  }

  async copyText(text: string) {
    try {
      await this.dom.copyToClipboard(text);
      this.toast.success('Copiato negli appunti');
    } catch {
      this.toast.error('Copia non riuscita');
    }
  }

  // ── Conferme ───────────────────────────────────────────────────────────

  openConfirm(title: string, message: string, fn: () => void) {
    this.confirmTitle.set(title);
    this.confirmMessage.set(message);
    this.confirmFn = fn;
    this.confirmOpen.set(true);
  }

  runConfirm() {
    this.confirmFn?.();
    this.confirmOpen.set(false);
    this.confirmFn = null;
  }

  cancelConfirm() {
    this.confirmOpen.set(false);
    this.confirmFn = null;
  }

  // ── Export / Import ────────────────────────────────────────────────────

  exportJson() {
    if (!this.hasData()) {
      this.toast.show('Nessun dato da esportare');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    this.dom.downloadText(this.svc.exportJson(), `didattica-${ts}.json`, 'application/json');
    this.toast.success('Backup esportato');
  }

  async importJson(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const total = this.svc.importJson(raw);
      this.toast.success(`Importati ${total} elementi`);
    } catch {
      this.toast.error('File non valido. Usa un backup JSON di Didattica.');
    }
    input.value = '';
  }

  // ── Formattazione date ─────────────────────────────────────────────────

  formatDate(date?: string): string {
    if (!date) return '';
    const d = new Date(date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    d.setHours(0, 0, 0, 0);
    if (d.getTime() === today.getTime()) return 'Oggi';
    if (d.getTime() === tomorrow.getTime()) return 'Domani';
    const diff = Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diff > 0 && diff <= 7) return `Tra ${diff} giorni`;
    if (diff < 0 && diff >= -7) return `${-diff} gg fa`;
    return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  isOverdue(date?: string): boolean {
    if (!date) return false;
    return new Date(date).getTime() < new Date().setHours(0, 0, 0, 0);
  }

  formatCreatedAt(iso?: string): string {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  private defaultAnnoScolastico(): string {
    const now = new Date();
    const year = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
    return `${year}/${year + 1}`;
  }
}
