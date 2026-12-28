import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DailyBriefService } from '../../core/services/daily-brief.service';
import { LlmService } from '../../core/services/llm.service';
import { MessageBubbleComponent } from '../../shared/message-bubble/message-bubble.component';
import { ButtonComponent } from '../../shared/components/button/button.component';

@Component({
  selector: 'app-daily-brief-tab',
  standalone: true,
  imports: [MatIconModule, MessageBubbleComponent, ButtonComponent],
  templateUrl: './daily-brief-tab.component.html',
  styleUrl: './daily-brief-tab.component.css',
  host: { class: 'flex flex-1 overflow-hidden min-w-0 h-full' },
})
export class DailyBriefTabComponent {
  private readonly brief = inject(DailyBriefService);
  readonly llm = inject(LlmService);

  readonly result = signal('');
  readonly generating = signal(false);
  readonly error = signal('');

  async generate(): Promise<void> {
    if (!this.llm.isReady()) {
      this.error.set('Carica prima il modello LLM locale (pulsante "Load Model").');
      return;
    }
    this.generating.set(true);
    this.error.set('');
    this.result.set('');
    try {
      this.result.set(await this.brief.generate());
    } catch (e: unknown) {
      this.error.set((e as Error)?.message ?? 'Errore durante la generazione.');
    }
    this.generating.set(false);
  }
}
