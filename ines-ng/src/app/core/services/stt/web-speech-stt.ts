import { signal } from '@angular/core';
import type { SttBackend, SttEngine, SttStartOptions, SttStatus } from './stt-engine';

/**
 * Browser Web Speech API engine. Zero download and excellent accuracy, but the
 * audio is sent to the vendor's servers — so it is the default, not the
 * privacy-preserving option.
 */
export class WebSpeechSttEngine implements SttEngine {
  readonly backend: SttBackend = 'web';
  readonly label = 'Web Speech (browser)';
  readonly status = signal<SttStatus>(this.supported() ? 'idle' : 'error');

  onResult: ((text: string, isFinal: boolean) => void) | null = null;
  onError: ((error: unknown) => void) | null = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private recognition: any = null;
  private active = false;

  private supported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as Record<string, unknown>;
    return !!(w['SpeechRecognition'] || w['webkitSpeechRecognition']);
  }

  async init(): Promise<boolean> {
    if (!this.supported()) {
      this.status.set('error');
      return false;
    }
    this.status.set('ready');
    return true;
  }

  start(opts: SttStartOptions): boolean {
    if (!this.supported()) {
      this.status.set('error');
      this.onError?.(new Error('SpeechRecognition is not available in this browser'));
      return false;
    }

    this.stop();

    const w = window as unknown as Record<string, any>;
    const SR = w['SpeechRecognition'] || w['webkitSpeechRecognition'];
    this.active = true;
    this.recognition = new SR();
    this.recognition.continuous = opts.continuous;
    this.recognition.interimResults = opts.interimResults;
    this.recognition.lang = opts.lang;

    this.recognition.onresult = (e: any) => {
      let interim = '';
      let final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t + ' ';
        else interim += t;
      }
      if (final) this.onResult?.(final.trim(), true);
      if (interim) this.onResult?.(interim, false);
    };
    this.recognition.onerror = (e: any) => this.onError?.(e);
    this.recognition.onend = () => {
      if (this.active && this.recognition) {
        try {
          this.recognition.start();
        } catch {
          /* browser may reject rapid restarts */
        }
      }
    };

    try {
      this.recognition.start();
      this.status.set('ready');
      return true;
    } catch (e) {
      this.active = false;
      this.onError?.(e);
      return false;
    }
  }

  stop(): void {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        /* noop */
      }
      this.recognition = null;
    }
  }

  abort(): void {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        /* noop */
      }
      this.recognition = null;
    }
  }

  dispose(): void {
    this.abort();
  }
}
