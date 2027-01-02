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

/** Una classe/sezione (es. 3A Informatica). */
export interface Classe {
  id: number;
  nome: string;
  indirizzo: string;
  annoScolastico: string;
  descrizione: string;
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

interface DidatticaState {
  materie: Materia[];
  classi: Classe[];
  programmazioni: Programmazione[];
  attivita: Attivita[];
  materiali: Materiale[];
}

const STORAGE_KEY = 'ines_didattica';

const EMPTY_STATE: DidatticaState = {
  materie: [],
  classi: [],
  programmazioni: [],
  attivita: [],
  materiali: [],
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

  addClasse(data: Omit<Classe, 'id'>): Classe {
    const c: Classe = { id: this.nextId(this.classi()), ...data };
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

  // ── Persistenza / import / export ──────────────────────────────────────

  snapshot(): DidatticaState {
    return {
      materie: this.materie(),
      classi: this.classi(),
      programmazioni: this.programmazioni(),
      attivita: this.attivita(),
      materiali: this.materiali(),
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
    return (
      this.materie().length +
      this.classi().length +
      this.programmazioni().length +
      this.attivita().length +
      this.materiali().length
    );
  }

  resetAll(): void {
    this.materie.set([]);
    this.classi.set([]);
    this.programmazioni.set([]);
    this.attivita.set([]);
    this.materiali.set([]);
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
}
