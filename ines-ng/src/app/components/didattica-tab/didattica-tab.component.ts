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
} from '../../core/services/didattica.service';
import { ToastService } from '../../core/services/toast.service';
import { DomUtilsService } from '../../core/services/dom-utils.service';
import { I18nService } from '../../core/services/i18n.service';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';

type View = 'panoramica' | 'materie' | 'classi' | 'programmazioni' | 'attivita' | 'materiali';

interface Colore {
  key: string;
  label: string;
  hex: string;
}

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

  // ── Navigazione ────────────────────────────────────────────────────────

  readonly view = signal<View>('panoramica');

  readonly navItems: { id: View; icon: string; label: string }[] = [
    { id: 'panoramica', icon: 'dashboard', label: 'Panoramica' },
    { id: 'materie', icon: 'menu_book', label: 'Materie' },
    { id: 'classi', icon: 'groups', label: 'Classi' },
    { id: 'programmazioni', icon: 'event_note', label: 'Programmazioni' },
    { id: 'attivita', icon: 'assignment', label: 'Attività' },
    { id: 'materiali', icon: 'folder', label: 'Materiale' },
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

  // ── Form Programmazione ────────────────────────────────────────────────

  readonly progModal = signal(false);
  readonly editingProgId = signal<number | null>(null);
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
  }));

  readonly hasData = computed(
    () =>
      this.svc.countMaterie() > 0 ||
      this.svc.countClassi() > 0 ||
      this.svc.countProgrammazioni() > 0 ||
      this.svc.countAttivita() > 0 ||
      this.svc.countMateriali() > 0,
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
    this.classeModal.set(true);
  }

  openClasseEdit(c: Classe) {
    this.editingClasseId.set(c.id);
    this.cNome.set(c.nome);
    this.cIndirizzo.set(c.indirizzo);
    this.cAnno.set(c.annoScolastico);
    this.cDescrizione.set(c.descrizione);
    this.classeModal.set(true);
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
    this.editingProgId.set(p.id);
    this.pMateriaId.set(p.materiaId);
    this.pClasseId.set(p.classeId);
    this.pTipo.set(p.tipo);
    this.pTitolo.set(p.titolo);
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
