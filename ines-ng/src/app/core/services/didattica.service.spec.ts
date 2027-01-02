import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DidatticaService } from './didattica.service';
import { StorageService } from './storage.service';

describe('DidatticaService', () => {
  let service: DidatticaService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [DidatticaService, StorageService],
    });
    service = TestBed.inject(DidatticaService);
  });

  it('initializes empty', () => {
    expect(service.materie()).toEqual([]);
    expect(service.classi()).toEqual([]);
    expect(service.programmazioni()).toEqual([]);
    expect(service.attivita()).toEqual([]);
    expect(service.materiali()).toEqual([]);
  });

  it('creates and updates materie and classi', () => {
    const m = service.addMateria({
      nome: 'Informatica',
      codice: 'INF',
      colore: 'blue',
      descrizione: 'Linguaggi e algoritmi',
    });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'Informatica',
      annoScolastico: '2025/2026',
      descrizione: '',
    });

    expect(m.id).toBe(1);
    expect(c.id).toBe(1);
    expect(service.countMaterie()).toBe(1);

    service.updateMateria(m.id, { nome: 'Sistemi e Reti' });
    expect(service.getMateria(m.id)?.nome).toBe('Sistemi e Reti');
    expect(service.nomeClasse(c.id)).toBe('3A');
  });

  it('manages programmazioni with moduli', () => {
    const m = service.addMateria({
      nome: 'Informatica',
      codice: 'INF',
      colore: 'blue',
      descrizione: '',
    });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'Inf',
      annoScolastico: '2025/2026',
      descrizione: '',
    });

    const p = service.addProgrammazione({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'annuale',
      titolo: 'Programmazione annuale',
      obiettivi: 'Obiettivi',
      competenze: 'Competenze',
      conoscenze: 'Conoscenze',
      abilita: 'Abilità',
      prerequisiti: 'Prerequisiti',
      metodologie: 'Metodologie',
      verifica: 'Verifica',
      recupero: 'Recupero',
      moduli: [{ id: 1, titolo: 'Algoritmi', unita: 'Introduzione\nFlow chart' }],
    });

    expect(p.moduli).toHaveLength(1);
    expect(p.createdAt).toBeTruthy();
    expect(service.countProgrammazioni()).toBe(1);

    service.updateProgrammazione(p.id, { titolo: 'Programmazione definitiva' });
    expect(service.getProgrammazione(p.id)?.titolo).toBe('Programmazione definitiva');
  });

  it('tracks attivita and prossime scadenze', () => {
    const m = service.addMateria({ nome: 'Inf', codice: 'INF', colore: 'blue', descrizione: '' });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'Inf',
      annoScolastico: '2025/2026',
      descrizione: '',
    });

    service.addAttivita({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'esercizio',
      titolo: 'Esercizio cicli',
      descrizione: '',
      scadenza: '2026-03-10',
      stato: 'da-fare',
      tags: ['python'],
    });
    service.addAttivita({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'compito',
      titolo: 'Compito funzioni',
      descrizione: '',
      stato: 'fatto',
      tags: [],
    });

    expect(service.countAttivita()).toBe(2);
    expect(service.attivitaAperte()).toBe(1);
    expect(service.prossimeScadenze()).toHaveLength(1);

    service.setStatoAttivita(service.attivita()[0].id, 'fatto');
    expect(service.attivitaAperte()).toBe(0);
  });

  it('stores materiali', () => {
    const m = service.addMateria({ nome: 'Inf', codice: 'INF', colore: 'blue', descrizione: '' });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'Inf',
      annoScolastico: '2025/2026',
      descrizione: '',
    });

    service.addMateriale({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'codice',
      titolo: 'Snippet bubble sort',
      contenuto: 'def bubble_sort(a):\n  ...',
    });
    expect(service.countMateriali()).toBe(1);
    expect(service.materiali()[0].contenuto).toContain('bubble_sort');
  });

  it('cascades deletions from materie and classi', () => {
    const m = service.addMateria({ nome: 'Inf', codice: 'INF', colore: 'blue', descrizione: '' });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'Inf',
      annoScolastico: '2025/2026',
      descrizione: '',
    });
    service.addProgrammazione({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'annuale',
      titolo: 'P',
      obiettivi: '',
      competenze: '',
      conoscenze: '',
      abilita: '',
      prerequisiti: '',
      metodologie: '',
      verifica: '',
      recupero: '',
    });
    service.addAttivita({
      materiaId: m.id,
      classeId: c.id,
      tipo: 'esercizio',
      titolo: 'A',
      descrizione: '',
      stato: 'da-fare',
      tags: [],
    });

    const result = service.deleteMateria(m.id);
    expect(result.programmazioni).toBe(1);
    expect(result.attivita).toBe(1);
    expect(service.programmazioni()).toEqual([]);
    expect(service.attivita()).toEqual([]);
  });

  it('exports and imports the whole state', () => {
    service.addMateria({ nome: 'Inf', codice: 'INF', colore: 'blue', descrizione: '' });
    const json = service.exportJson();

    service.resetAll();
    expect(service.countMaterie()).toBe(0);

    const total = service.importJson(json);
    expect(total).toBe(1);
    expect(service.countMaterie()).toBe(1);
    expect(service.getMateria(1)?.nome).toBe('Inf');
  });

  it('rejects invalid import data', () => {
    expect(() => service.importJson('not json')).toThrow();
  });

  it('builds a deterministic A041 template plan', () => {
    const t = service.buildTemplatePiano('2025/2026', 2, 1);
    expect(t.annoScolastico).toBe('2025/2026');
    expect(t.voci.length).toBeGreaterThan(20);
    expect(t.titolo).toContain('2025/2026');
    expect(t.voci.every((v) => v.stato === 'da-fare')).toBe(true);
  });

  it('manages piani annuali and voci', () => {
    const t = service.buildTemplatePiano('2025/2026');
    const p = service.addPiano(t);
    expect(service.countPiani()).toBe(1);
    expect(p.id).toBe(1);
    expect(p.voci.length).toBeGreaterThan(0);

    const voceId = p.voci[0].id;
    service.cycleVoceStato(p.id, voceId);
    expect(service.getPiano(p.id)?.voci[0].stato).toBe('in-corso');

    service.addVoce(p.id, {
      categoria: 'altro',
      periodo: 'Giugno',
      titolo: 'Voce extra',
      note: '',
      stato: 'da-fare',
    });
    expect(service.getPiano(p.id)?.voci.length).toBe(p.voci.length + 1);

    service.deleteVoce(p.id, voceId);
    expect(service.getPiano(p.id)?.voci.some((v) => v.id === voceId)).toBe(false);
  });

  it('persists piani through export/import', () => {
    service.addPiano(service.buildTemplatePiano('2025/2026'));
    const json = service.exportJson();
    service.resetAll();
    expect(service.countPiani()).toBe(0);

    service.importJson(json);
    expect(service.countPiani()).toBe(1);
    expect(service.piani()[0].voci.length).toBeGreaterThan(0);
  });

  it('supports classi with multiple materie', () => {
    service.addMateria({ nome: 'Informatica', codice: 'INF', colore: 'blue', descrizione: '' });
    service.addMateria({ nome: 'Matematica', codice: 'MAT', colore: 'green', descrizione: '' });
    const c = service.addClasse({
      nome: '3A',
      indirizzo: 'IT',
      annoScolastico: '2025/2026',
      descrizione: '',
      materieIds: [1, 2],
    });
    expect(c.materieIds).toEqual([1, 2]);
    expect(service.getClasse(c.id)?.materieIds).toHaveLength(2);
  });

  it('manages documenti archivio', () => {
    const d = service.addDocumento({
      annoScolastico: '2022/2023',
      classeId: 0,
      materiaId: 0,
      tipo: 'scansione',
      titolo: 'Scansione compito',
      descrizione: '',
      fileName: 'scan.pdf',
      fileSize: 1000,
      fileType: 'application/pdf',
      hasFile: true,
    });
    expect(service.countDocumenti()).toBe(1);
    expect(d.id).toBe(1);

    service.deleteDocumento(d.id);
    expect(service.countDocumenti()).toBe(0);
  });

  it('loads demo data only when empty', () => {
    expect(service.loadDemoData()).toBe(true);
    expect(service.countMaterie()).toBe(4);
    expect(service.countClassi()).toBe(3);
    expect(service.countProgrammazioni()).toBe(2);
    expect(service.countAttivita()).toBe(4);
    expect(service.countMateriali()).toBe(2);
    expect(service.countPiani()).toBe(1);
    expect(service.countDocumenti()).toBe(3);

    const multi = service.classi().find((c) => c.materieIds.length > 1);
    expect(multi).toBeTruthy();

    // non duplica
    expect(service.loadDemoData()).toBe(false);
    expect(service.countMaterie()).toBe(4);
  });
});
