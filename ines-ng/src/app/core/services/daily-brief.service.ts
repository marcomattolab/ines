import { Injectable, inject } from '@angular/core';
import { TodoService } from './todo.service';
import { SecondBrainService } from './second-brain.service';
import { ReminderService } from './reminder.service';
import { LlmService } from './llm.service';

export interface BriefItem {
  text: string;
  meta?: string;
}

export interface DailyBriefData {
  todos: BriefItem[];
  notes: BriefItem[];
  reminders: BriefItem[];
}

/**
 * System prompt for the proactive "Daily Brief" — a local, on-device morning
 * summary of the user's tasks, recent notes and upcoming reminders.
 */
export const DAILY_BRIEF_SYSTEM = `You are INES, the user's proactive local assistant.
Generate a concise personal daily brief from the data provided. Answer in the same language as the user's data (Italian by default).
Use Markdown with exactly these sections:
## 🎯 Priorità (top tasks), ## 📝 Contesto (from recent notes), ## ⏰ Promemoria, ## ✅ Focus consigliato per oggi.
Be warm, concrete and brief. Do not invent facts that are not in the data; if a section is empty, say so in one short line.`;

/** Builds the user prompt (structured context) — pure and unit-testable. */
export function buildDailyBriefPrompt(data: DailyBriefData): string {
  const lines: string[] = [];
  lines.push('Ecco i miei dati di oggi. Prepara il briefing.');
  lines.push('');
  lines.push('### Attività da fare');
  if (!data.todos.length) lines.push('- (nessuna attività in sospeso)');
  for (const t of data.todos) lines.push(`- ${t.text}${t.meta ? ` — ${t.meta}` : ''}`);
  lines.push('');
  lines.push('### Note e memorie recenti');
  if (!data.notes.length) lines.push('- (nessuna nota)');
  for (const n of data.notes) lines.push(`- ${n.text}${n.meta ? ` — ${n.meta}` : ''}`);
  lines.push('');
  lines.push('### Promemoria futuri');
  if (!data.reminders.length) lines.push('- (nessun promemoria)');
  for (const r of data.reminders) lines.push(`- ${r.text}${r.meta ? ` — ${r.meta}` : ''}`);
  return lines.join('\n');
}

@Injectable({ providedIn: 'root' })
export class DailyBriefService {
  private readonly todo = inject(TodoService);
  private readonly brain = inject(SecondBrainService);
  private readonly reminders = inject(ReminderService);
  private readonly llm = inject(LlmService);

  /** Aggregates the user's local data into a compact, privacy-preserving context. */
  collect(): DailyBriefData {
    const now = Date.now();

    const todos: BriefItem[] = this.todo
      .todos()
      .filter((t) => !t.done)
      .sort((a, b) => {
        const pa = a.priority === 'priority' ? 0 : 1;
        const pb = b.priority === 'priority' ? 0 : 1;
        return pa - pb || (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
      })
      .slice(0, 10)
      .map((t) => ({
        text: t.text,
        meta: [t.dueDate ? `scadenza ${t.dueDate}` : '', t.category ?? '']
          .filter(Boolean)
          .join(', '),
      }));

    const notes: BriefItem[] = this.brain
      .notes()
      .slice()
      .sort((a, b) => b.date - a.date)
      .slice(0, 8)
      .map((n) => ({ text: n.text, meta: n.kind === 'memory' ? 'memoria' : '' }));

    const reminders: BriefItem[] = this.reminders
      .reminders()
      .filter((r) => r.at > now)
      .sort((a, b) => a.at - b.at)
      .slice(0, 5)
      .map((r) => ({
        text: r.text,
        meta: new Date(r.at).toLocaleString('it-IT', {
          weekday: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
      }));

    return { todos, notes, reminders };
  }

  /**
   * Generates the brief with the local LLM (queued, so it never collides with
   * Chat/Translate). Everything stays on-device.
   */
  async generate(
    onToken?: (partial: string, done: boolean, full: string) => void,
  ): Promise<string> {
    if (!this.llm.isReady()) throw new Error('Load the model first.');
    const prompt = buildDailyBriefPrompt(this.collect());
    return this.llm.generateQueued(DAILY_BRIEF_SYSTEM, prompt, [], onToken ?? (() => {}));
  }
}
