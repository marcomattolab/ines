import { describe, it, expect, vi } from 'vitest';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(),
}));

import { buildDailyBriefPrompt, DailyBriefData } from './daily-brief.service';

function data(partial: Partial<DailyBriefData> = {}): DailyBriefData {
  return { todos: [], notes: [], reminders: [], ...partial };
}

describe('DailyBriefService — buildDailyBriefPrompt', () => {
  it('lists todos, notes and reminders with their metadata', () => {
    const prompt = buildDailyBriefPrompt(
      data({
        todos: [{ text: 'Preparare slide', meta: 'scadenza 2026-12-30, work' }],
        notes: [{ text: 'Idea progetto X', meta: 'memoria' }],
        reminders: [{ text: 'Chiamata cliente', meta: 'lun 10:00' }],
      }),
    );
    expect(prompt).toContain('### Attività da fare');
    expect(prompt).toContain('Preparare slide');
    expect(prompt).toContain('scadenza 2026-12-30, work');
    expect(prompt).toContain('### Note e memorie recenti');
    expect(prompt).toContain('Idea progetto X');
    expect(prompt).toContain('### Promemoria futuri');
    expect(prompt).toContain('Chiamata cliente — lun 10:00');
  });

  it('shows explicit empty states when there is no data', () => {
    const prompt = buildDailyBriefPrompt(data());
    expect(prompt).toContain('(nessuna attività in sospeso)');
    expect(prompt).toContain('(nessuna nota)');
    expect(prompt).toContain('(nessun promemoria)');
  });
});
