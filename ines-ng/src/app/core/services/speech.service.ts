import { Injectable, signal, inject, effect } from '@angular/core';
import { SettingsService } from './settings.service';
import { WebSpeechSttEngine } from './stt/web-speech-stt';
import { VoskSttEngine } from './stt/vosk-stt';
import type { SttEngine, SttBackend, SttStatus } from './stt/stt-engine';

/** Wake word for the always-listening mode: "INES", "hey INES", "ehi INES", … */
const WAKE_RE = /\b(?:hey\s+|ehi\s+|ok\s+)?ines\b/i;

/**
 * Punctuation normalization rules — hoisted to module scope so they are not
 * rebuilt on every speech-recognition result.
 */
const PUNCTUATION_RULES: [RegExp, string][] = [
  [/\bcomma\b/gi, ','],
  [/\bperiod\b/gi, '.'],
  [/\bdot\b/gi, '.'],
  [/\bfull stop\b/gi, '.'],
  [/\bquestion mark\b/gi, '?'],
  [/\bexclamation point\b/gi, '!'],
  [/\bexclamation mark\b/gi, '!'],
  [/\bnew line\b/gi, '\n'],
  [/\bnewline\b/gi, '\n'],
  [/\bnext line\b/gi, '\n'],
  [/\bcolon\b/gi, ':'],
  [/\bsemicolon\b/gi, ';'],
  [/\bopen paren\b/gi, '('],
  [/\bopen parenthesis\b/gi, '('],
  [/\bclose paren\b/gi, ')'],
  [/\bclose parenthesis\b/gi, ')'],
  [/\bdash\b/gi, '-'],
  [/\bhyphen\b/gi, '-'],
  [/\bslash\b/gi, '/'],
  [/\bforward slash\b/gi, '/'],
  [/\bbackslash\b/gi, '\\'],
  [/\basterisk\b/gi, '*'],
  [/\bhash\b/gi, '#'],
  [/\bhashtag\b/gi, '#'],
  [/\bat sign\b/gi, '@'],
  [/\bampersand\b/gi, '&'],
  [/\bpercent\b/gi, '%'],
  [/\bdollar sign\b/gi, '$'],
  [/\beuro sign\b/gi, '€'],
  [/\bdouble quote\b/gi, '"'],
  [/\bsingle quote\b/gi, "'"],
];

/**
 * Whitespace-cleanup rules, applied in order after punctuation normalization.
 */
const SPACE_CLEAN_RULES: [RegExp, string][] = [
  [/\s+,/g, ','],
  [/\s+\./g, '.'],
  [/\s+\?/g, '?'],
  [/\s+!/g, '!'],
  [/\s+:/g, ':'],
  [/\s+;/g, ';'],
  [/\s+\)/g, ')'],
  [/\(\s+/g, '('],
  [/\s+-/g, '-'],
  [/\s+\//g, '/'],
  [/\s+@/g, '@'],
  [/\s+#/g, '#'],
  [/\s+&/g, '&'],
  [/\s+\*/g, '*'],
  [/\s+\\/g, '\\'],
  [/\s+\$/g, '$'],
  [/\s+%/g, '%'],
  [/\s+"/g, '"'],
  [/\s+'/g, "'"],
  [/\n\s+/g, '\n'],
  [/\s+(?=\n)/g, ''],
  [/\.\s*\./g, '.'],
  [/,\s*\./g, '.'],
  [/,\s+,/g, ','],
  [/[^\S\n]{2,}/g, ' '],
];

@Injectable({ providedIn: 'root' })
export class SpeechService {
  private readonly settings = inject(SettingsService);

  readonly speaking = signal<boolean>(false);
  readonly activeId = signal<string | null>(null);
  readonly voices = signal<SpeechSynthesisVoice[]>([]);

  readonly recording = signal(false);
  readonly recordingTimer = signal('');
  readonly wakeListening = signal(false);
  readonly wakeTranscript = signal('');

  /** Active STT backend (mirrors SettingsService.sttEngine). */
  readonly sttBackend = this.settings.sttEngine;
  /** Loading/readiness of the active engine and its model (e.g. Vosk download). */
  readonly sttStatus = signal<SttStatus>('idle');
  readonly sttError = signal<string | null>(null);

  private synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;

  private engine: SttEngine | null = null;
  private engineBackend: SttBackend | null = null;

  private recordingBaseText = '';
  private recordingCallback: ((text: string) => void) | null = null;
  private recordingSeconds = 0;
  private recordingIntervalId: ReturnType<typeof setInterval> | null = null;

  private wakeOnCommand: ((text: string) => void) | null = null;
  private wakeArmed = false;
  private wakeAllFinal = '';
  private wakeCmdFinal = '';
  private wakeSilenceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (this.synth) {
      const refresh = () => this.voices.set(this.synth?.getVoices() ?? []);
      refresh();
      this.synth.addEventListener('voiceschanged', refresh);
    }

    // Swap the STT engine when the backend setting changes. Selecting Vosk also
    // starts the (one-time) model download + conversion in the background.
    effect(() => {
      const backend = this.settings.sttEngine();
      if (this.engineBackend !== backend) {
        this.getEngine();
        if (backend === 'vosk' && this.engine) this.ensureEngineReady(this.engine);
      }
    });
  }

  // ── Text-to-speech ──

  speak(id: string, text: string, langOrName?: string, voiceUri?: string): void {
    if (!this.synth) return;

    this.stop();

    this.activeId.set(id);
    this.speaking.set(true);

    // Clean text: remove HTML tags or special markdown formatting for speech
    const cleanText = this.stripMarkdownAndHtml(text);

    const utterance = new SpeechSynthesisUtterance(cleanText);

    if (langOrName) {
      const locale = this.getLanguageCode(langOrName);
      utterance.lang = locale;

      const voices = this.synth.getVoices();
      const matchedVoice =
        (voiceUri && voices.find((v) => v.voiceURI === voiceUri)) ||
        voices.find(
          (v) =>
            (v.lang.toLowerCase() === locale.toLowerCase() ||
              v.lang.toLowerCase().startsWith(locale.split('-')[0].toLowerCase())) &&
            (v.name.toLowerCase().includes('natural') ||
              v.name.toLowerCase().includes('premium') ||
              v.name.toLowerCase().includes('google') ||
              v.name.toLowerCase().includes('siri') ||
              v.name.toLowerCase().includes('microsoft')),
        ) ||
        voices.find(
          (v) =>
            v.lang.toLowerCase() === locale.toLowerCase() ||
            v.lang.toLowerCase().startsWith(locale.split('-')[0].toLowerCase()),
        );

      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }
    }

    utterance.onend = () => this.handleSpeechEnd(id);
    utterance.onerror = () => this.handleSpeechEnd(id);

    this.currentUtterance = utterance;
    this.synth.speak(utterance);
  }

  stop(): void {
    if (!this.synth) return;
    this.synth.cancel();
    this.speaking.set(false);
    this.activeId.set(null);
    this.currentUtterance = null;
  }

  toggle(id: string, text: string, langOrName?: string): void {
    if (this.speaking() && this.activeId() === id) {
      this.stop();
    } else {
      this.speak(id, text, langOrName ?? 'en-US');
    }
  }

  private handleSpeechEnd(id: string): void {
    if (this.activeId() === id) {
      this.speaking.set(false);
      this.activeId.set(null);
      this.currentUtterance = null;
    }
  }

  private getLanguageCode(lang: string): string {
    const maps: Record<string, string> = {
      italian: 'it-IT',
      'it-it': 'it-IT',
      english: 'en-US',
      'en-us': 'en-US',
      french: 'fr-FR',
      'fr-fr': 'fr-FR',
      german: 'de-DE',
      'de-de': 'de-DE',
      spanish: 'es-ES',
      'es-es': 'es-ES',
      portuguese: 'pt-PT',
      'pt-pt': 'pt-PT',
      chinese: 'zh-CN',
      'zh-cn': 'zh-CN',
      japanese: 'ja-JP',
      'ja-jp': 'ja-JP',
      arabic: 'ar-SA',
      'ar-sa': 'ar-SA',
      russian: 'ru-RU',
      'ru-ru': 'ru-RU',
    };

    return maps[lang.toLowerCase()] || lang;
  }

  // ── STT engine plumbing ──

  private createEngine(backend: SttBackend): SttEngine {
    return backend === 'vosk' ? new VoskSttEngine() : new WebSpeechSttEngine();
  }

  /** Returns the active engine, creating it lazily on first use or backend switch. */
  private getEngine(): SttEngine {
    const backend = this.settings.sttEngine();
    if (this.engine && this.engineBackend === backend) return this.engine;

    this.disposeEngine();
    this.engine = this.createEngine(backend);
    this.engineBackend = backend;
    this.engine.onError = (error) => this.handleEngineError(error);
    this.sttError.set(null);
    this.sttStatus.set(this.engine.status());
    return this.engine;
  }

  /** Starts model loading when the engine is idle (Vosk) — no-op when ready/loading. */
  private ensureEngineReady(engine: SttEngine): void {
    const status = engine.status();
    if (status === 'ready' || status === 'loading') return;

    this.sttStatus.set('loading');
    void engine.init().then((ok) => {
      if (this.engine === engine) this.sttStatus.set(ok ? 'ready' : 'error');
    });
  }

  private handleEngineError(error: unknown): void {
    console.warn('[STT]', error);
    this.sttError.set(error instanceof Error ? error.message : String(error));
    if (this.recording()) this.stopRecording();
    if (this.wakeListening()) this.stopWakeListening();
  }

  private disposeEngine(): void {
    if (this.engine) {
      try {
        this.engine.dispose();
      } catch {
        /* noop */
      }
      this.engine = null;
      this.engineBackend = null;
    }
  }

  // ── Recording (dictation) ──

  startRecording(baseText: string, onResult: (text: string) => void): boolean {
    const engine = this.getEngine();
    if (engine.status() !== 'ready') {
      this.ensureEngineReady(engine);
      if (engine.status() !== 'ready') return false;
    }

    this.stopWakeListening();

    this.recordingBaseText = baseText.trim();
    if (this.recordingBaseText) this.recordingBaseText += ' ';
    this.recordingCallback = onResult;

    engine.onResult = (text, isFinal) => this.handleRecordingResult(text, isFinal);
    engine.onError = (error) => this.handleEngineError(error);

    const ok = engine.start({
      lang: navigator.language || 'en-US',
      continuous: true,
      interimResults: true,
    });
    if (!ok) return false;

    this.recording.set(true);
    this.recordingSeconds = 0;

    this.recordingIntervalId = setInterval(() => {
      this.recordingSeconds++;
      const m = Math.floor(this.recordingSeconds / 60)
        .toString()
        .padStart(2, '0');
      const s = (this.recordingSeconds % 60).toString().padStart(2, '0');
      this.recordingTimer.set(`${m}:${s}`);
    }, 1000);

    return true;
  }

  private handleRecordingResult(text: string, isFinal: boolean): void {
    if (isFinal) {
      const clean = this.normalizePunctuation(text.trim());
      if (clean) this.recordingBaseText += clean + ' ';
      this.recordingCallback?.(this.recordingBaseText);
    } else {
      this.recordingCallback?.(this.recordingBaseText + `[${text}]`);
    }
  }

  stopRecording(): string {
    if (this.engine) {
      try {
        this.engine.stop();
      } catch {
        /* noop */
      }
      this.engine.onResult = null;
    }
    this.recording.set(false);
    if (this.recordingIntervalId) {
      clearInterval(this.recordingIntervalId);
      this.recordingIntervalId = null;
    }
    this.recordingTimer.set('');
    const finalText = this.recordingBaseText.trim();
    this.recordingBaseText = '';
    this.recordingCallback = null;
    return finalText;
  }

  abortRecording(): void {
    if (this.engine) {
      try {
        this.engine.abort();
      } catch {
        /* noop */
      }
      this.engine.onResult = null;
    }
    this.recording.set(false);
    if (this.recordingIntervalId) {
      clearInterval(this.recordingIntervalId);
      this.recordingIntervalId = null;
    }
    this.recordingTimer.set('');
    this.recordingBaseText = '';
    this.recordingCallback = null;
  }

  // ── Wake word (always-listening) ──

  /**
   * Always-listening mode: waits for the wake word ("INES", "hey INES", …),
   * then captures the following command until a short silence, and calls
   * `onCommand` with it. Recognition keeps running afterwards.
   */
  startWakeListening(onCommand: (text: string) => void): boolean {
    const engine = this.getEngine();
    if (engine.status() !== 'ready') {
      this.ensureEngineReady(engine);
      if (engine.status() !== 'ready') return false;
    }

    this.stopWakeListening();

    this.wakeOnCommand = onCommand;
    this.wakeArmed = false;
    this.wakeAllFinal = '';
    this.wakeCmdFinal = '';

    engine.onResult = (text, isFinal) => this.handleWakeResult(text, isFinal);
    engine.onError = (error) => this.handleEngineError(error);

    const ok = engine.start({
      lang: navigator.language || 'en-US',
      continuous: true,
      interimResults: true,
    });
    if (!ok) return false;

    this.wakeListening.set(true);
    this.wakeTranscript.set('');
    return true;
  }

  private handleWakeResult(text: string, isFinal: boolean): void {
    if (!isFinal) {
      const base = this.wakeArmed ? this.wakeCmdFinal : this.wakeAllFinal;
      this.wakeTranscript.set((base + text).trim());
      return;
    }

    const final = text.trim() + ' ';
    if (!this.wakeArmed) {
      this.wakeAllFinal += final;
      const match = this.wakeAllFinal.match(WAKE_RE);
      if (match && match[0]) {
        this.wakeArmed = true;
        const idx = this.wakeAllFinal.toLowerCase().indexOf(match[0].toLowerCase());
        const after = this.wakeAllFinal.slice(idx + match[0].length).trim();
        this.wakeCmdFinal = after ? after + ' ' : '';
      }
      this.wakeTranscript.set(this.wakeAllFinal.trim());
    } else {
      this.wakeCmdFinal += final;
      this.wakeTranscript.set(this.wakeCmdFinal.trim());
    }

    if (this.wakeArmed) this.resetWakeSilence();
  }

  stopWakeListening(): void {
    this.wakeListening.set(false);
    if (this.wakeSilenceTimer) {
      clearTimeout(this.wakeSilenceTimer);
      this.wakeSilenceTimer = null;
    }
    if (this.engine) {
      try {
        this.engine.abort();
      } catch {
        /* noop */
      }
      this.engine.onResult = null;
    }
    this.wakeTranscript.set('');
    this.wakeArmed = false;
    this.wakeAllFinal = '';
    this.wakeCmdFinal = '';
    this.wakeOnCommand = null;
  }

  private resetWakeSilence(): void {
    if (this.wakeSilenceTimer) clearTimeout(this.wakeSilenceTimer);
    this.wakeSilenceTimer = setTimeout(() => {
      const cmd = this.wakeCmdFinal.trim();
      this.wakeArmed = false;
      this.wakeAllFinal = '';
      this.wakeCmdFinal = '';
      this.wakeTranscript.set('');
      if (cmd) this.wakeOnCommand?.(cmd);
    }, 1600);
  }

  // ── Text cleaning ──

  private stripMarkdownAndHtml(text: string): string {
    if (!text) return '';
    let result = text.replace(/<\/?[^>]+(>|$)/g, '');
    result = result.replace(/```[\s\S]*?```/g, '[Code block omitted]');
    result = result.replace(/\*\*([^*]+)\*\*/g, '$1');
    result = result.replace(/\*([^*]+)\*/g, '$1');
    result = result.replace(/`([^`]+)`/g, '$1');
    return result;
  }

  private normalizePunctuation(text: string): string {
    let result = text;
    for (const [regex, replacement] of PUNCTUATION_RULES) {
      result = result.replace(regex, replacement);
    }
    return this.cleanPunctuationSpaces(result);
  }

  private cleanPunctuationSpaces(text: string): string {
    let result = text;
    for (const [regex, replacement] of SPACE_CLEAN_RULES) {
      result = result.replace(regex, replacement);
    }
    return result;
  }
}
