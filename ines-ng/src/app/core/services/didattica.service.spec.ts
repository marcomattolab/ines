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
});
