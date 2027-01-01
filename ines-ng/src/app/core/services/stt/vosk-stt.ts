import { signal } from '@angular/core';
import type { SttBackend, SttEngine, SttStartOptions, SttStatus } from './stt-engine';
import { resolveVoskModelUrl } from './vosk-model';

/** Pinned CDN build of vosk-browser (UMD → sets `globalThis.Vosk`). */
const VOSK_LIB_URL = 'https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js';

// Shared dynamic-import promise — loaded once per page (mirrors LlmService).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let voskLibPromise: Promise<any> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function importVosk(): Promise<any> {
  if (!voskLibPromise) {
    voskLibPromise = new Function('url', 'return import(url)')(VOSK_LIB_URL).then(() => {
      const globals = globalThis as unknown as Record<string, any>;
      if (!globals['Vosk']) throw new Error('Vosk global not found after import');
      return globals['Vosk'];
    });
  }
  return voskLibPromise!;
}

/** Naive linear resample of a mono Float32Array (no anti-aliasing — fine for speech). */
function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const i0 = Math.floor(position);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const fraction = position - i0;
    out[i] = input[i0] * (1 - fraction) + input[i1] * fraction;
  }
  return out;
}

/**
 * Fully offline Vosk engine. Loads vosk-browser from a pinned CDN build and the
 * Italian small model (zip → tar.gz conversion + IndexedDB cache). Audio is
 * captured from the microphone and fed to the recognizer at 16 kHz.
 */
export class VoskSttEngine implements SttEngine {
  readonly backend: SttBackend = 'vosk';
  readonly label = 'Vosk (offline)';
  readonly status = signal<SttStatus>('idle');

  onResult: ((text: string, isFinal: boolean) => void) | null = null;
  onError: ((error: unknown) => void) | null = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private vosk: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private model: any = null;
  private modelUrl: string | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private recognizer: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private stream: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private audioContext: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private processor: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private source: any = null;
  private active = false;

  async init(): Promise<boolean> {
    if (this.status() === 'ready') return true;
    this.status.set('loading');
    try {
      this.vosk = await importVosk();
      this.modelUrl = await resolveVoskModelUrl();
      this.model = await this.vosk.createModel(this.modelUrl);
      this.model.on('error', (message: { error?: string }) =>
        this.onError?.(message?.error ?? message),
      );
      this.status.set('ready');
      return true;
    } catch (error) {
      this.status.set('error');
      this.onError?.(error);
      return false;
    }
  }

  start(_opts: SttStartOptions): boolean {
    if (this.status() !== 'ready' || !this.model) {
      this.onError?.(new Error('Vosk model is not ready'));
      return false;
    }
    this.stop();
    this.active = true;
    void this.startAsync();
    return true;
  }

  private async startAsync(): Promise<void> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (!this.active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;

      const AudioCtx =
        (window as unknown as Record<string, any>)['AudioContext'] ||
        (window as unknown as Record<string, any>)['webkitAudioContext'];
      this.audioContext = new AudioCtx({ sampleRate: 16000 });
      this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);

      this.recognizer = new this.model.KaldiRecognizer(16000);
      this.recognizer.on('partialresult', (message: { result?: { partial?: string } }) =>
        this.onResult?.(message?.result?.partial ?? '', false),
      );
      this.recognizer.on('result', (message: { result?: { text?: string } }) =>
        this.onResult?.(message?.result?.text ?? '', true),
      );
      this.recognizer.on('error', (message: { error?: string }) =>
        this.onError?.(message?.error ?? message),
      );

      this.processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!this.active || !this.recognizer) return;
        try {
          const input = event.inputBuffer;
          const samples = resampleLinear(input.getChannelData(0), input.sampleRate, 16000);
          this.recognizer.acceptWaveformFloat(samples, 16000);
        } catch (error) {
          this.onError?.(error);
        }
      };

      this.source = this.audioContext.createMediaStreamSource(stream);
      // Connect through a zero-gain node so the mic is never played back.
      const mute = this.audioContext.createGain();
      mute.gain.value = 0;
      this.source.connect(this.processor);
      this.processor.connect(mute);
      mute.connect(this.audioContext.destination);
    } catch (error) {
      this.active = false;
      this.onError?.(error);
    }
  }

  stop(): void {
    this.active = false;
    if (this.recognizer) {
      try {
        this.recognizer.retrieveFinalResult();
      } catch {
        /* noop */
      }
    }
    this.cleanupAudio();
    const recognizer = this.recognizer;
    this.recognizer = null;
    if (recognizer) {
      setTimeout(() => {
        try {
          recognizer.remove();
        } catch {
          /* noop */
        }
      }, 150);
    }
  }

  abort(): void {
    this.active = false;
    this.cleanupAudio();
    const recognizer = this.recognizer;
    this.recognizer = null;
    if (recognizer) {
      try {
        recognizer.remove();
      } catch {
        /* noop */
      }
    }
  }

  dispose(): void {
    this.abort();
    if (this.model) {
      try {
        this.model.terminate();
      } catch {
        /* noop */
      }
      this.model = null;
    }
    if (this.modelUrl) {
      URL.revokeObjectURL(this.modelUrl);
      this.modelUrl = null;
    }
    this.status.set('idle');
  }

  private cleanupAudio(): void {
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        /* noop */
      }
      this.source = null;
    }
    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        /* noop */
      }
      this.processor = null;
    }
    if (this.audioContext) {
      try {
        void this.audioContext.close();
      } catch {
        /* noop */
      }
      this.audioContext = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track: MediaStreamTrack) => track.stop());
      this.stream = null;
    }
  }
}
