import { Injectable, signal, computed, effect, inject } from '@angular/core';
import { StorageService } from './storage.service';

/** Una disciplina insegnata (es. Informatica, Sistemi e Reti, TPSIT). */
export interface Materia {
  id: number;
  nome: string;
  codice: string;
  colore: string;
  descrizione: string;
}

/** Una classe/sezione (es. 3A Informatica). Può avere una o più discipline. */
export interface Classe {
  id: number;
  nome: string;
  indirizzo: string;
  annoScolastico: string;
  descrizione: string;
  materieIds: number[];
}

export type TipoProgrammazione = 'annuale' | 'uda' | 'educazione-civica';

/** Un modulo didattico; `unita` contiene le unità didattiche, una per riga. */
export interface Modulo {
  id: number;
  titolo: string;
  unita: string;
}

/**
 * Programmazione disciplinare legata a una materia e una classe.
 * I campi testuali riprendono la documentazione che un docente deve
 * predisporre durante l'anno (obiettivi, competenze, prerequisiti, …).
 */
export interface Programmazione {
  id: number;
  materiaId: number;
  classeId: number;
  tipo: TipoProgrammazione;
  titolo: string;
  obiettivi: string;
  competenze: string;
  conoscenze: string;
  abilita: string;
  prerequisiti: string;
  metodologie: string;
  verifica: string;
  recupero: string;
  moduli: Modulo[];
  createdAt: string;
}

export type TipoAttivita = 'esercizio' | 'compito' | 'verifica' | 'laboratorio';
export type StatoAttivita = 'da-fare' | 'in-corso' | 'fatto';

/** Esercizio, compito, verifica o attività di laboratorio. */
export interface Attivita {
  id: number;
  materiaId: number;
  classeId: number;
  tipo: TipoAttivita;
  titolo: string;
  descrizione: string;
  scadenza?: string;
  stato: StatoAttivita;
  tags: string[];
}

export type TipoMateriale = 'appunti' | 'eserciziario' | 'codice' | 'link' | 'pdf' | 'altro';

/** Materiale didattico: dispense, eserciziari, snippet di codice, link. */
export interface Materiale {
  id: number;
  materiaId: number;
  classeId: number;
  tipo: TipoMateriale;
  titolo: string;
  contenuto: string;
  createdAt: string;
}

export type VoceCategoria =
  | 'programmazione'
  | 'classe'
  | 'verifiche'
  | 'laboratorio'
  | 'sicurezza'
  | 'collegiali'
  | 'inclusione'
  | 'altro';

export type StatoVoce = 'da-fare' | 'in-corso' | 'fatto';

/** Una voce del piano annuale: documento da predisporre o step da svolgere. */
export interface VocePiano {
  id: number;
  categoria: VoceCategoria;
  titolo: string;
  note: string;
  periodo: string;
  scadenza?: string;
  stato: StatoVoce;
}

/** Piano di documentazione e step per un intero anno scolastico. */
export interface PianoAnnuale {
  id: number;
  annoScolastico: string;
  titolo: string;
  materiaId: number;
  classeId: number;
  voci: VocePiano[];
  createdAt: string;
}

export type TipoDocumento =
  | 'scansione'
  | 'programmazione'
  | 'verifica'
  | 'registro'
  | 'materiale'
  | 'altro';

/** Documento d'archivio: scansione, programmazione o altro file di un anno scolastico. */
export interface Documento {
  id: number;
  annoScolastico: string;
  classeId: number;
  materiaId: number;
  tipo: TipoDocumento;
  titolo: string;
  descrizione: string;
  data?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  hasFile?: boolean;
  createdAt: string;
}

interface DidatticaState {
  materie: Materia[];
  classi: Classe[];
  programmazioni: Programmazione[];
  attivita: Attivita[];
  materiali: Materiale[];
  piani: PianoAnnuale[];
  documenti: Documento[];
}

const STORAGE_KEY = 'ines_didattica';

const EMPTY_STATE: DidatticaState = {
  materie: [],
  classi: [],
  programmazioni: [],
  attivita: [],
  materiali: [],
  piani: [],
  documenti: [],
};

@Injectable({ providedIn: 'root' })
export class DidatticaService {
  private readonly storage = inject(StorageService);

  private readonly initial = this.load();

  readonly materie = signal<Materia[]>(this.initial.materie);
  readonly classi = signal<Classe[]>(this.initial.classi);
  readonly programmazioni = signal<Programmazione[]>(this.initial.programmazioni);
  readonly attivita = signal<Attivita[]>(this.initial.attivita);
  readonly materiali = signal<Materiale[]>(this.initial.materiali);
  readonly piani = signal<PianoAnnuale[]>(this.initial.piani);
  readonly documenti = signal<Documento[]>(this.initial.documenti);

  constructor() {
    effect(() => {
      this.storage.set(STORAGE_KEY, this.snapshot());
    });
  }

  // ── Derived ────────────────────────────────────────────────────────────

  readonly countMaterie = computed(() => this.materie().length);
  readonly countClassi = computed(() => this.classi().length);
  readonly countProgrammazioni = computed(() => this.programmazioni().length);
  readonly countAttivita = computed(() => this.attivita().length);
  readonly countMateriali = computed(() => this.materiali().length);
  readonly countPiani = computed(() => this.piani().length);
  readonly countDocumenti = computed(() => this.documenti().length);

  readonly attivitaAperte = computed(
    () => this.attivita().filter((a) => a.stato !== 'fatto').length,
  );

  readonly prossimeScadenze = computed(() =>
    this.attivita()
      .filter((a) => a.scadenza && a.stato !== 'fatto')
      .sort((a, b) => (a.scadenza! < b.scadenza! ? -1 : a.scadenza! > b.scadenza! ? 1 : 0))
      .slice(0, 6),
  );

  // ── Lookup helpers ─────────────────────────────────────────────────────

  getMateria(id: number): Materia | undefined {
    return this.materie().find((m) => m.id === id);
  }

  getClasse(id: number): Classe | undefined {
    return this.classi().find((c) => c.id === id);
  }

  getProgrammazione(id: number): Programmazione | undefined {
    return this.programmazioni().find((p) => p.id === id);
  }

  getPiano(id: number): PianoAnnuale | undefined {
    return this.piani().find((p) => p.id === id);
  }

  nomeMateria(id: number): string {
    return this.getMateria(id)?.nome ?? '—';
  }

  nomeClasse(id: number): string {
    return this.getClasse(id)?.nome ?? '—';
  }

  // ── Materie ────────────────────────────────────────────────────────────

  addMateria(data: Omit<Materia, 'id'>): Materia {
    const m: Materia = { id: this.nextId(this.materie()), ...data };
    this.materie.update((l) => [...l, m]);
    return m;
  }

  updateMateria(id: number, patch: Partial<Omit<Materia, 'id'>>): void {
    this.materie.update((l) => l.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  deleteMateria(id: number): { programmazioni: number; attivita: number; materiali: number } {
    this.materie.update((l) => l.filter((m) => m.id !== id));
    const p = this.programmazioni().filter((x) => x.materiaId === id).length;
    const a = this.attivita().filter((x) => x.materiaId === id).length;
    const mat = this.materiali().filter((x) => x.materiaId === id).length;
    this.programmazioni.update((l) => l.filter((x) => x.materiaId !== id));
    this.attivita.update((l) => l.filter((x) => x.materiaId !== id));
    this.materiali.update((l) => l.filter((x) => x.materiaId !== id));
    return { programmazioni: p, attivita: a, materiali: mat };
  }

  // ── Classi ─────────────────────────────────────────────────────────────

  addClasse(data: Omit<Classe, 'id' | 'materieIds'> & { materieIds?: number[] }): Classe {
    const c: Classe = {
      id: this.nextId(this.classi()),
      materieIds: data.materieIds ?? [],
      nome: data.nome,
      indirizzo: data.indirizzo,
      annoScolastico: data.annoScolastico,
      descrizione: data.descrizione,
    };
    this.classi.update((l) => [...l, c]);
    return c;
  }

  updateClasse(id: number, patch: Partial<Omit<Classe, 'id'>>): void {
    this.classi.update((l) => l.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  deleteClasse(id: number): { programmazioni: number; attivita: number; materiali: number } {
    this.classi.update((l) => l.filter((c) => c.id !== id));
    const p = this.programmazioni().filter((x) => x.classeId === id).length;
    const a = this.attivita().filter((x) => x.classeId === id).length;
    const mat = this.materiali().filter((x) => x.classeId === id).length;
    this.programmazioni.update((l) => l.filter((x) => x.classeId !== id));
    this.attivita.update((l) => l.filter((x) => x.classeId !== id));
    this.materiali.update((l) => l.filter((x) => x.classeId !== id));
    return { programmazioni: p, attivita: a, materiali: mat };
  }

  // ── Programmazioni ─────────────────────────────────────────────────────

  addProgrammazione(
    data: Omit<Programmazione, 'id' | 'createdAt' | 'moduli'> & { moduli?: Modulo[] },
  ): Programmazione {
    const p: Programmazione = {
      id: this.nextId(this.programmazioni()),
      moduli: data.moduli ?? [],
      createdAt: new Date().toISOString(),
      titolo: data.titolo,
      materiaId: data.materiaId,
      classeId: data.classeId,
      tipo: data.tipo,
      obiettivi: data.obiettivi,
      competenze: data.competenze,
      conoscenze: data.conoscenze,
      abilita: data.abilita,
      prerequisiti: data.prerequisiti,
      metodologie: data.metodologie,
      verifica: data.verifica,
      recupero: data.recupero,
    };
    this.programmazioni.update((l) => [...l, p]);
    return p;
  }

  updateProgrammazione(id: number, patch: Partial<Omit<Programmazione, 'id'>>): void {
    this.programmazioni.update((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  deleteProgrammazione(id: number): void {
    this.programmazioni.update((l) => l.filter((p) => p.id !== id));
  }

  // ── Attività ───────────────────────────────────────────────────────────

  addAttivita(data: Omit<Attivita, 'id'>): Attivita {
    const a: Attivita = { id: this.nextId(this.attivita()), ...data };
    this.attivita.update((l) => [...l, a]);
    return a;
  }

  updateAttivita(id: number, patch: Partial<Omit<Attivita, 'id'>>): void {
    this.attivita.update((l) => l.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  setStatoAttivita(id: number, stato: StatoAttivita): void {
    this.attivita.update((l) => l.map((a) => (a.id === id ? { ...a, stato } : a)));
  }

  deleteAttivita(id: number): void {
    this.attivita.update((l) => l.filter((a) => a.id !== id));
  }

  // ── Materiale ──────────────────────────────────────────────────────────

  addMateriale(data: Omit<Materiale, 'id' | 'createdAt'>): Materiale {
    const m: Materiale = {
      id: this.nextId(this.materiali()),
      createdAt: new Date().toISOString(),
      ...data,
    };
    this.materiali.update((l) => [...l, m]);
    return m;
  }

  updateMateriale(id: number, patch: Partial<Omit<Materiale, 'id'>>): void {
    this.materiali.update((l) => l.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  deleteMateriale(id: number): void {
    this.materiali.update((l) => l.filter((m) => m.id !== id));
  }

  // ── Piani annuali ──────────────────────────────────────────────────────

  addPiano(data: Omit<PianoAnnuale, 'id' | 'createdAt'>): PianoAnnuale {
    const p: PianoAnnuale = {
      id: this.nextId(this.piani()),
      createdAt: new Date().toISOString(),
      ...data,
    };
    this.piani.update((l) => [...l, p]);
    return p;
  }

  updatePiano(id: number, patch: Partial<Omit<PianoAnnuale, 'id'>>): void {
    this.piani.update((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  deletePiano(id: number): void {
    this.piani.update((l) => l.filter((p) => p.id !== id));
  }

  setVoceStato(pianoId: number, voceId: number, stato: StatoVoce): void {
    this.piani.update((l) =>
      l.map((p) =>
        p.id !== pianoId
          ? p
          : { ...p, voci: p.voci.map((v) => (v.id === voceId ? { ...v, stato } : v)) },
      ),
    );
  }

  cycleVoceStato(pianoId: number, voceId: number): void {
    const piano = this.getPiano(pianoId);
    const voce = piano?.voci.find((v) => v.id === voceId);
    if (!voce) return;
    const order: StatoVoce[] = ['da-fare', 'in-corso', 'fatto'];
    this.setVoceStato(pianoId, voceId, order[(order.indexOf(voce.stato) + 1) % order.length]);
  }

  addVoce(pianoId: number, voce: Omit<VocePiano, 'id'>): void {
    this.piani.update((l) =>
      l.map((p) => {
        if (p.id !== pianoId) return p;
        const next = p.voci.reduce((max, v) => Math.max(max, v.id), 0) + 1;
        return { ...p, voci: [...p.voci, { id: next, ...voce }] };
      }),
    );
  }

  deleteVoce(pianoId: number, voceId: number): void {
    this.piani.update((l) =>
      l.map((p) => (p.id !== pianoId ? p : { ...p, voci: p.voci.filter((v) => v.id !== voceId) })),
    );
  }

  /**
   * Piano A041 standard, deterministico (nessun modello AI richiesto).
   * Copre documentazione didattica, di classe, verifiche/valutazioni,
   * laboratorio, sicurezza e organi collegiali distribuiti sull'anno.
   */
  buildTemplatePiano(
    annoScolastico: string,
    materiaId = 0,
    classeId = 0,
  ): Omit<PianoAnnuale, 'id' | 'createdAt'> {
    let seq = 0;
    const voce = (
      categoria: VoceCategoria,
      periodo: string,
      titolo: string,
      note = '',
    ): VocePiano => ({ id: ++seq, categoria, periodo, titolo, note, stato: 'da-fare' });

    const voci: VocePiano[] = [
      voce(
        'programmazione',
        'Settembre',
        'Programmazione disciplinare annuale',
        'Per ogni disciplina assegnata',
      ),
      voce(
        'programmazione',
        'Settembre',
        'Programmazione per competenze',
        'Conoscenze, abilità e competenze per unità',
      ),
      voce(
        'verifiche',
        'Settembre',
        'Prove di ingresso',
        'Somministrazione, correzione e tabulazione',
      ),
      voce(
        'classe',
        'Settembre',
        'Analisi situazione iniziale della classe',
        'Osservazioni, colloqui e primi dati',
      ),
      voce(
        'classe',
        'Settembre',
        'Relazione sui livelli di partenza',
        'Da consegnare al Consiglio di classe',
      ),

      voce(
        'programmazione',
        'Ottobre',
        'Programmazione definitiva / classi parallele',
        'Eventuale condivisione con il dipartimento',
      ),
      voce(
        'programmazione',
        'Ottobre',
        'UDA (Unità di Apprendimento)',
        'Se previste dall\u2019istituto',
      ),
      voce(
        'laboratorio',
        'Ottobre',
        'Piano delle attività laboratoriali',
        'Schede esercitazioni e consegne',
      ),
      voce(
        'verifiche',
        'Ottobre',
        'Criteri e griglie di valutazione',
        'Scritte, orali, pratiche e rubriche per competenze',
      ),

      voce(
        'verifiche',
        'Novembre-Dicembre',
        'Verifiche e valutazioni',
        'Scritte, orali e pratiche di laboratorio',
      ),
      voce(
        'classe',
        'Novembre-Dicembre',
        'Monitoraggio andamento didattico',
        'Annotazione argomenti e registrazione voti',
      ),
      voce(
        'collegiali',
        'Novembre-Dicembre',
        'Comunicazioni alle famiglie',
        'Secondo le procedure d\u2019istituto',
      ),

      voce(
        'collegiali',
        'Gennaio',
        'Scrutinio primo quadrimestre',
        'Verbale e partecipazione al Consiglio',
      ),
      voce(
        'collegiali',
        'Gennaio',
        'Proposte di voto e giudizi',
        'Con motivazioni delle valutazioni',
      ),

      voce(
        'verifiche',
        'Febbraio-Marzo',
        'Attività di recupero e consolidamento',
        'Verifiche di recupero e potenziamento',
      ),
      voce(
        'programmazione',
        'Febbraio-Marzo',
        'Aggiornamento programmazione',
        'Eventuali rimodulazioni in itinere',
      ),

      voce('verifiche', 'Aprile', 'Monitoraggio competenze', 'Verifica degli obiettivi raggiunti'),
      voce('verifiche', 'Aprile', 'Preparazione verifiche finali', 'Pianificazione e simulazioni'),

      voce('programmazione', 'Maggio', 'Programmi effettivamente svolti', 'Per ciascuna classe'),
      voce('classe', 'Maggio', 'Relazioni finali', 'Andamento didattico della classe'),
      voce('collegiali', 'Maggio', 'Documentazione esami di Stato', 'Solo per le classi quinte'),

      voce('collegiali', 'Giugno', 'Scrutini finali', 'Verbali e proposte di voto'),
      voce('programmazione', 'Giugno', 'Relazione finale disciplinare', 'Per ciascuna disciplina'),

      voce(
        'classe',
        "Tutto l'anno",
        'Registro elettronico personale',
        'Argomenti svolti, presenze, voti',
      ),
      voce(
        'inclusione',
        "Tutto l'anno",
        'PDP per studenti DSA/BES',
        'In collaborazione con il Consiglio di classe',
      ),
      voce(
        'inclusione',
        "Tutto l'anno",
        'PEI per studenti con disabilità',
        'In collaborazione con CdC e GLO',
      ),
      voce(
        'sicurezza',
        "Tutto l'anno",
        'Sicurezza e procedure di laboratorio',
        'Presa visione DVR, emergenze, segnalazioni',
      ),
      voce('collegiali', "Tutto l'anno", 'Verbali CdC e scrutini', 'Se incaricato'),
      voce(
        'altro',
        "Tutto l'anno",
        'Formazione e aggiornamento',
        'Attività di formazione professionale',
      ),
    ];

    const materia = materiaId ? this.nomeMateria(materiaId) : '';
    const classe = classeId ? this.nomeClasse(classeId) : '';
    const discipline =
      !materiaId && classeId
        ? (this.getClasse(classeId)?.materieIds ?? [])
            .map((id) => this.nomeMateria(id))
            .filter(Boolean)
            .join(', ')
        : '';
    const titolo = `Piano annuale ${annoScolastico}${materia ? ' · ' + materia : ''}${
      discipline ? ' · ' + discipline : ''
    }${classe ? ' · ' + classe : ''}`;
    return { annoScolastico, titolo, materiaId, classeId, voci };
  }

  // ── Documenti archivio ────────────────────────────────────────────────

  addDocumento(data: Omit<Documento, 'id' | 'createdAt'>): Documento {
    const d: Documento = {
      id: this.nextId(this.documenti()),
      createdAt: new Date().toISOString(),
      ...data,
    };
    this.documenti.update((l) => [...l, d]);
    return d;
  }

  updateDocumento(id: number, patch: Partial<Omit<Documento, 'id'>>): void {
    this.documenti.update((l) => l.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  deleteDocumento(id: number): void {
    this.documenti.update((l) => l.filter((d) => d.id !== id));
  }

  // ── Persistenza / import / export ──────────────────────────────────────

  snapshot(): DidatticaState {
    return {
      materie: this.materie(),
      classi: this.classi(),
      programmazioni: this.programmazioni(),
      attivita: this.attivita(),
      materiali: this.materiali(),
      piani: this.piani(),
      documenti: this.documenti(),
    };
  }

  exportJson(): string {
    return JSON.stringify(this.snapshot(), null, 2);
  }

  /** Replaces the whole state with the parsed data. Returns the total number of items. */
  importJson(raw: string): number {
    const data = JSON.parse(raw) as Partial<DidatticaState>;
    if (!data || typeof data !== 'object') {
      throw new Error('Formato non valido');
    }
    this.materie.set(this.sanitizeMaterie(data.materie));
    this.classi.set(this.sanitizeClassi(data.classi));
    this.programmazioni.set(this.sanitizeProgrammazioni(data.programmazioni));
    this.attivita.set(this.sanitizeAttivita(data.attivita));
    this.materiali.set(this.sanitizeMateriali(data.materiali));
    this.piani.set(this.sanitizePiani(data.piani));
    this.documenti.set(this.sanitizeDocumenti(data.documenti));
    return (
      this.materie().length +
      this.classi().length +
      this.programmazioni().length +
      this.attivita().length +
      this.materiali().length +
      this.piani().length +
      this.documenti().length
    );
  }

  resetAll(): void {
    this.materie.set([]);
    this.classi.set([]);
    this.programmazioni.set([]);
    this.attivita.set([]);
    this.materiali.set([]);
    this.piani.set([]);
    this.documenti.set([]);
  }

  /**
   * Popola un piccolo dataset dimostrativo coerente (solo se vuoto), utile
   * per esplorare tutte le sezioni: materie, classi multi-disciplina,
   * programmazioni, attività, materiale, piano annuale e archivio.
   * Ritorna false se i dati sono già presenti.
   */
  loadDemoData(): boolean {
    if (this.materie().length > 0) return false;

    const inf = this.addMateria({
      nome: 'Informatica',
      codice: 'INF',
      colore: 'blue',
      descrizione: 'Programmazione, OOP e Java',
    });
    const sre = this.addMateria({
      nome: 'Sistemi e Reti',
      codice: 'SRE',
      colore: 'cyan',
      descrizione: 'Reti, protocolli e sistemi operativi',
    });
    const gpoi = this.addMateria({
      nome: 'GPOI',
      codice: 'GPOI',
      colore: 'amber',
      descrizione: 'Gestione Progetto e Organizzazione d\u2019Impresa',
    });
    const ec = this.addMateria({
      nome: 'Educazione Civica',
      codice: 'EC',
      colore: 'purple',
      descrizione: 'Attività trasversali',
    });

    const c3a = this.addClasse({
      nome: '3A',
      indirizzo: 'Informatica e Telecomunicazioni',
      annoScolastico: '2025/2026',
      descrizione: '',
      materieIds: [inf.id, sre.id, ec.id],
    });
    const c4a = this.addClasse({
      nome: '4A',
      indirizzo: 'Informatica e Telecomunicazioni',
      annoScolastico: '2025/2026',
      descrizione: '',
      materieIds: [inf.id, ec.id],
    });
    const c5b = this.addClasse({
      nome: '5B',
      indirizzo: 'Informatica e Telecomunicazioni',
      annoScolastico: '2025/2026',
      descrizione: '',
      materieIds: [gpoi.id, ec.id],
    });

    this.addProgrammazione({
      materiaId: inf.id,
      classeId: c4a.id,
      tipo: 'annuale',
      titolo: 'Programmazione annuale Informatica — 4A',
      obiettivi: 'Padroneggiare la programmazione a oggetti e la progettazione UML.',
      competenze: 'Progettare e realizzare applicativi in Java a partire da modelli UML.',
      conoscenze: 'Classi, oggetti, ereditarietà, polimorfismo, strutture dati.',
      abilita: 'Analizzare un problema e tradurlo in classi e metodi.',
      prerequisiti: 'Costrutti base del linguaggio e logica di programmazione.',
      metodologie: 'Lezione frontale, laboratorio, cooperative learning, problem solving.',
      verifica: 'Verifiche scritte, orali e pratiche con griglie di valutazione.',
      recupero: 'Recupero in itinere e peer tutoring.',
      moduli: [
        { id: 1, titolo: 'Introduzione alla OOP', unita: 'Classi e oggetti\nIncapsulamento' },
        { id: 2, titolo: 'Ereditarietà e Polimorfismo', unita: 'Classi astratte\nInterfacce' },
        { id: 3, titolo: 'Strutture dati', unita: 'Array\nArrayList' },
      ],
    });
    this.addProgrammazione({
      materiaId: gpoi.id,
      classeId: c5b.id,
      tipo: 'annuale',
      titolo: 'Programmazione annuale GPOI — 5B',
      obiettivi: 'Comprendere la gestione di un progetto e l\u2019organizzazione d\u2019impresa.',
      competenze: 'Redigere un piano di progetto con WBS, tempi e risorse.',
      conoscenze: 'Ciclo di vita del progetto, WBS, budget, qualità.',
      abilita: 'Costruire diagrammi di Gantt e documentazione tecnica.',
      prerequisiti: 'Concetti economici di base.',
      metodologie: 'Casi di studio e project work.',
      verifica: 'Prove semistrutturate e project work.',
      recupero: 'Studio assistito e recupero in itinere.',
      moduli: [
        { id: 1, titolo: 'Gestire progetti e fare impresa', unita: '' },
        { id: 2, titolo: 'Dall\u2019idea al progetto', unita: '' },
      ],
    });

    this.addAttivita({
      materiaId: inf.id,
      classeId: c4a.id,
      tipo: 'esercizio',
      titolo: 'Esercizio: classe Libro in Java',
      descrizione: 'Implementare la classe Libro con incapsulamento e costruttori.',
      scadenza: '2026-01-15',
      stato: 'da-fare',
      tags: ['java', 'oop'],
    });
    this.addAttivita({
      materiaId: inf.id,
      classeId: c4a.id,
      tipo: 'compito',
      titolo: 'Compito: diagramma UML e codifica',
      descrizione: 'Progettare il diagramma delle classi e realizzare il codice.',
      scadenza: '2026-03-10',
      stato: 'in-corso',
      tags: ['uml', 'java'],
    });
    this.addAttivita({
      materiaId: gpoi.id,
      classeId: c5b.id,
      tipo: 'verifica',
      titolo: 'Verifica: WBS e Gantt',
      descrizione: 'Costruire la WBS e il diagramma di Gantt di un evento.',
      scadenza: '2026-05-20',
      stato: 'da-fare',
      tags: ['wbs', 'gpoi'],
    });
    this.addAttivita({
      materiaId: sre.id,
      classeId: c3a.id,
      tipo: 'laboratorio',
      titolo: 'Laboratorio: subnetting IPv4',
      descrizione: 'Calcolo di sottoreti e configurazione in Packet Tracer.',
      scadenza: '2026-02-12',
      stato: 'da-fare',
      tags: ['reti'],
    });

    this.addMateriale({
      materiaId: inf.id,
      classeId: c4a.id,
      tipo: 'codice',
      titolo: 'Snippet: bubble sort in Java',
      contenuto:
        'public static void bubbleSort(int[] a) {\n  for (int i = 0; i < a.length - 1; i++)\n    for (int j = 0; j < a.length - i - 1; j++)\n      if (a[j] > a[j + 1]) { int t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; }\n}',
    });
    this.addMateriale({
      materiaId: gpoi.id,
      classeId: c5b.id,
      tipo: 'appunti',
      titolo: 'Dispensa: ciclo di vita del progetto',
      contenuto: 'Avvio, pianificazione, esecuzione, monitoraggio e chiusura.',
    });

    this.addPiano(this.buildTemplatePiano('2025/2026', 0, c4a.id));

    this.addDocumento({
      annoScolastico: '2024/2025',
      classeId: c4a.id,
      materiaId: inf.id,
      tipo: 'programmazione',
      titolo: 'Programmazione 2024/2025 Informatica 4A',
      descrizione: 'Anno precedente — utile come fonte per clonare.',
      data: '2024-10-15',
      fileName: 'programmazione-4a-2024.docx',
      hasFile: false,
    });
    this.addDocumento({
      annoScolastico: '2024/2025',
      classeId: c4a.id,
      materiaId: inf.id,
      tipo: 'verifica',
      titolo: 'Verifica di recupero OOP',
      descrizione: '',
      data: '2025-03-20',
      fileName: 'verifica-recupero-oop.pdf',
      hasFile: false,
    });
    this.addDocumento({
      annoScolastico: '2024/2025',
      classeId: c5b.id,
      materiaId: gpoi.id,
      tipo: 'scansione',
      titolo: 'Scansione griglia di valutazione',
      descrizione: '',
      data: '2025-01-10',
      fileName: 'griglia-valutazione.jpg',
      hasFile: false,
    });

    return true;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private load(): DidatticaState {
    const data = this.storage.get<DidatticaState>(STORAGE_KEY);
    if (!data || typeof data !== 'object') return { ...EMPTY_STATE };
    return {
      materie: this.sanitizeMaterie(data.materie),
      classi: this.sanitizeClassi(data.classi),
      programmazioni: this.sanitizeProgrammazioni(data.programmazioni),
      attivita: this.sanitizeAttivita(data.attivita),
      materiali: this.sanitizeMateriali(data.materiali),
      piani: this.sanitizePiani(data.piani),
      documenti: this.sanitizeDocumenti(data.documenti),
    };
  }

  private nextId(list: { id: number }[]): number {
    return list.reduce((max, x) => Math.max(max, x.id), 0) + 1;
  }

  private str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
  }

  private num(v: unknown, fallback = 0): number {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  private sanitizeMaterie(raw: unknown): Materia[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        nome: this.str(x.nome),
        codice: this.str(x.codice),
        colore: this.str(x.colore, 'blue'),
        descrizione: this.str(x.descrizione),
      }));
  }

  private sanitizeClassi(raw: unknown): Classe[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        nome: this.str(x.nome),
        indirizzo: this.str(x.indirizzo),
        annoScolastico: this.str(x.annoScolastico),
        descrizione: this.str(x.descrizione),
        materieIds: Array.isArray(x.materieIds)
          ? x.materieIds.filter((n: any) => typeof n === 'number')
          : [],
      }));
  }

  private sanitizeProgrammazioni(raw: unknown): Programmazione[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        materiaId: this.num(x.materiaId),
        classeId: this.num(x.classeId),
        tipo: this.progTipo(x.tipo),
        titolo: this.str(x.titolo),
        obiettivi: this.str(x.obiettivi),
        competenze: this.str(x.competenze),
        conoscenze: this.str(x.conoscenze),
        abilita: this.str(x.abilita),
        prerequisiti: this.str(x.prerequisiti),
        metodologie: this.str(x.metodologie),
        verifica: this.str(x.verifica),
        recupero: this.str(x.recupero),
        moduli: Array.isArray(x.moduli)
          ? x.moduli
              .filter((m: any) => m && typeof m === 'object')
              .map((m: any) => ({
                id: this.num(m.id),
                titolo: this.str(m.titolo),
                unita: this.str(m.unita),
              }))
          : [],
        createdAt: this.str(x.createdAt),
      }));
  }

  private sanitizeAttivita(raw: unknown): Attivita[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        materiaId: this.num(x.materiaId),
        classeId: this.num(x.classeId),
        tipo: this.attivitaTipo(x.tipo),
        titolo: this.str(x.titolo),
        descrizione: this.str(x.descrizione),
        ...(x.scadenza ? { scadenza: this.str(x.scadenza) } : {}),
        stato: this.statoAttivita(x.stato),
        tags: Array.isArray(x.tags) ? x.tags.filter((t: any) => typeof t === 'string') : [],
      }));
  }

  private sanitizeMateriali(raw: unknown): Materiale[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        materiaId: this.num(x.materiaId),
        classeId: this.num(x.classeId),
        tipo: this.materialeTipo(x.tipo),
        titolo: this.str(x.titolo),
        contenuto: this.str(x.contenuto),
        createdAt: this.str(x.createdAt),
      }));
  }

  private sanitizePiani(raw: unknown): PianoAnnuale[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        annoScolastico: this.str(x.annoScolastico),
        titolo: this.str(x.titolo),
        materiaId: this.num(x.materiaId),
        classeId: this.num(x.classeId),
        voci: Array.isArray(x.voci)
          ? x.voci
              .filter((v: any) => v && typeof v === 'object')
              .map((v: any) => ({
                id: this.num(v.id),
                categoria: this.voceCategoria(v.categoria),
                titolo: this.str(v.titolo),
                note: this.str(v.note),
                periodo: this.str(v.periodo, "Tutto l'anno"),
                ...(v.scadenza ? { scadenza: this.str(v.scadenza) } : {}),
                stato: this.statoVoce(v.stato),
              }))
          : [],
        createdAt: this.str(x.createdAt),
      }));
  }

  private sanitizeDocumenti(raw: unknown): Documento[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x: any) => ({
        id: this.num(x.id),
        annoScolastico: this.str(x.annoScolastico),
        classeId: this.num(x.classeId),
        materiaId: this.num(x.materiaId),
        tipo: this.tipoDocumento(x.tipo),
        titolo: this.str(x.titolo),
        descrizione: this.str(x.descrizione),
        ...(x.data ? { data: this.str(x.data) } : {}),
        ...(x.fileName ? { fileName: this.str(x.fileName) } : {}),
        ...(x.fileSize ? { fileSize: this.num(x.fileSize) } : {}),
        ...(x.fileType ? { fileType: this.str(x.fileType) } : {}),
        hasFile: !!x.hasFile,
        createdAt: this.str(x.createdAt),
      }));
  }

  private progTipo(v: unknown): TipoProgrammazione {
    return ['annuale', 'uda', 'educazione-civica'].includes(v as string)
      ? (v as TipoProgrammazione)
      : 'annuale';
  }

  private attivitaTipo(v: unknown): TipoAttivita {
    return ['esercizio', 'compito', 'verifica', 'laboratorio'].includes(v as string)
      ? (v as TipoAttivita)
      : 'esercizio';
  }

  private statoAttivita(v: unknown): StatoAttivita {
    return ['da-fare', 'in-corso', 'fatto'].includes(v as string)
      ? (v as StatoAttivita)
      : 'da-fare';
  }

  private materialeTipo(v: unknown): TipoMateriale {
    return ['appunti', 'eserciziario', 'codice', 'link', 'pdf', 'altro'].includes(v as string)
      ? (v as TipoMateriale)
      : 'appunti';
  }

  private voceCategoria(v: unknown): VoceCategoria {
    return [
      'programmazione',
      'classe',
      'verifiche',
      'laboratorio',
      'sicurezza',
      'collegiali',
      'inclusione',
      'altro',
    ].includes(v as string)
      ? (v as VoceCategoria)
      : 'altro';
  }

  private statoVoce(v: unknown): StatoVoce {
    return ['da-fare', 'in-corso', 'fatto'].includes(v as string) ? (v as StatoVoce) : 'da-fare';
  }

  private tipoDocumento(v: unknown): TipoDocumento {
    return ['scansione', 'programmazione', 'verifica', 'registro', 'materiale', 'altro'].includes(
      v as string,
    )
      ? (v as TipoDocumento)
      : 'altro';
  }
}
