import type { Signal } from '@angular/core';

/** Available speech-to-text backends. 'web' = browser Web Speech API (default). */
export type SttBackend = 'web' | 'vosk';

export type SttStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SttStartOptions {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
}

/**
 * Pluggable speech-to-text engine contract. The rest of the app talks to
 * `SpeechService`, which routes to the active engine — components never know
 * which backend is running.
 *
 * Engines emit transcript chunks through `onResult(text, isFinal)`:
 * - `isFinal = false` → interim/partial result (still being spoken)
 * - `isFinal = true`  → a committed, final segment
 */
export interface SttEngine {
  readonly backend: SttBackend;
  readonly label: string;
  /** Loading/readiness of the engine and its model (e.g. Vosk download). */
  readonly status: Signal<SttStatus>;

  /** Loads the engine/model. Resolves `true` when ready to start. */
  init(): Promise<boolean>;
  /** Starts capturing audio. Returns `false` when the engine cannot start. */
  start(opts: SttStartOptions): boolean;
  /** Graceful stop — flushes any pending final result. */
  stop(): void;
  /** Aborts immediately, discarding pending speech. */
  abort(): void;
  /** Releases the recognizer and any loaded model. */
  dispose(): void;

  onResult: ((text: string, isFinal: boolean) => void) | null;
  onError: ((error: unknown) => void) | null;
}

export const STT_BACKENDS: { id: SttBackend; label: string }[] = [
  { id: 'web', label: 'Web Speech (browser)' },
  { id: 'vosk', label: 'Vosk (offline)' },
];
