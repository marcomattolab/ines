import { Injectable, signal, computed } from '@angular/core';

export type ModelStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ProgressState {
  pct: number;
  label: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Optional per-request sampling overrides (e.g. low temperature for factual/JSON tasks). */
export interface SamplerParams {
  temperature?: number;
  topK?: number;
  seed?: number;
}

/** Low-temperature sampling for factual/JSON/translation tasks. */
export const PRECISE_SAMPLER: SamplerParams = { temperature: 0.2, topK: 20 };

/**
 * Options for persistent multi-turn conversations (see `generateInSession`).
 * A session keeps one LiteRT-LM `Conversation` alive between turns so the
 * KV cache from previous turns is reused instead of re-prefilling the whole
 * system prompt + history on every message.
 */
export interface SessionOptions {
  signal?: AbortSignal;
  maxOutputTokens?: number;
  sampler?: SamplerParams;
  /** Variable per-turn context (e.g. RAG results) prepended to the user message. */
  context?: string;
}

/** Internal state of one live (KV-cache-reusing) conversation. */
interface ConversationSession {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  conversation: any;
  /** Stable system preface for this session — reused while it does not change. */
  system: string;
  /** Turns already sent to the live conversation (used for compaction/rebuild). */
  turns: ChatMessage[];
}

/** Live conversations are compacted once they grow past this many turns. */
const SESSION_MAX_TURNS = 16;
/** …keeping this many of the most recent turns after compaction. */
const SESSION_KEEP_TURNS = 8;

/**
 * LiteRT-LM Web API (the replacement for the deprecated MediaPipe LLM
 * Inference API). Pinned to an exact version because the JS API is currently
 * in Early Preview. WASM is auto-loaded from the package's `wasm/` directory.
 */
const LITERTLM_CORE_URL = 'https://cdn.jsdelivr.net/npm/@litert-lm/core@0.19.0/+esm';

// Shared dynamic-import promise — the module is loaded once per page.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let litertlmModulePromise: Promise<any> | null = null;

function importLiteRtLm(): Promise<any> {
  if (!litertlmModulePromise) {
    // Dynamic CDN import at runtime — Function() bypasses TS static analysis.
    litertlmModulePromise = new Function('url', 'return import(url)')(LITERTLM_CORE_URL);
  }
  return litertlmModulePromise!;
}

/** Extracts the text content from a LiteRT-LM streaming message chunk. */
function extractMessageText(msg: any): string {
  if (!msg) return '';
  const content = msg.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((part: any) => part?.type === 'text')
      .map((part: any) => part?.text ?? '')
      .join('');
  }
  return '';
}

@Injectable({ providedIn: 'root' })
export class LlmService {
  readonly modelStatus = signal<ModelStatus>('idle');
  readonly modelName = signal<string>('No model loaded');
  /** WebGPU availability — drives the backend messaging in the UI. */
  readonly supportsWebGpu = signal(this.detectWebGpu());
  readonly progress = signal<ProgressState>({ pct: 0, label: '' });
  readonly isReady = computed(() => this.modelStatus() === 'ready');
  readonly isBusy = signal(false);

  readonly modelMaxTokens = signal(8192);
  readonly contextWindow = signal(8192);
  readonly temperature = signal(0.8);
  readonly randomSeed = signal(101);
  readonly topK = signal(40);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private engine: any = null;
  private lastRequestTime = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private sessions = new Map<string, ConversationSession>();

  /**
   * Builds a LiteRT-LM Engine from a model source (URL, File or Blob).
   * Passing the File/Blob directly — instead of buffering it into an
   * ArrayBuffer first — avoids duplicating a multi-GB model in memory, which
   * can otherwise crash the tab (white page) when loading large models.
   */
  private async createEngine(model: Blob | string): Promise<any> {
    const { Engine } = await importLiteRtLm();
    return Engine.create({ model });
  }

  /** Creates a fresh conversation with the system prompt and history as preface. */
  private async createConversation(
    system: string,
    history: ChatMessage[],
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<any> {
    const { SamplerType } = await importLiteRtLm();
    return this.engine.createConversation({
      preface: {
        messages: [
          { role: 'system', content: system },
          ...history.map((h) => ({ role: h.role, content: h.content })),
        ],
      },
      sessionConfig: {
        maxOutputTokens: maxOutputTokens ?? this.modelMaxTokens(),
        samplerParams: {
          type: SamplerType.TOP_K,
          k: sampler?.topK ?? this.topK(),
          temperature: sampler?.temperature ?? this.temperature(),
          seed: sampler?.seed ?? this.randomSeed(),
        },
      },
    });
  }

  private markModelReady(fileName: string): void {
    try {
      sessionStorage.setItem('model_loaded_previously', 'true');
    } catch (e) {
      console.warn('Failed to cache model in sessionStorage:', e);
    }
    this.setProgress(100, 'Model ready!');
    this.modelStatus.set('ready');
    this.modelName.set(fileName.replace(/\.(litertlm|task|bin)$/, ''));
  }

  async initModel(file: File): Promise<void> {
    this.modelStatus.set('loading');
    void this.resetSessions();
    this.setProgress(5, 'Initializing LiteRT-LM runtime...');

    try {
      this.setProgress(30, `Loading model into ${this.backendLabel()} (this can take a while)...`);
      this.engine = await this.createEngine(file);

      // Cache in the background — don't block the UI on a multi-GB IndexedDB write.
      void this.saveModelToCache(file.name, file).catch((cacheErr) =>
        console.warn('Failed to cache model in IndexedDB:', cacheErr),
      );

      this.markModelReady(file.name);
    } catch (err: any) {
      console.error('Model load error:', err);
      this.modelStatus.set('error');
      this.modelName.set('Error: ' + (err?.message ?? err));
      throw err;
    }
  }

  async initModelFromUrl(url: string, fileName: string): Promise<void> {
    this.modelStatus.set('loading');
    void this.resetSessions();
    this.setProgress(5, 'Connecting to model stream...');

    try {
      let chunks: BlobPart[] = [];
      let loaded = 0;

      // Resume an interrupted download from the partial cache when possible.
      const partial = await this.getPartialModelCache(url);
      if (partial) {
        chunks.push(partial.blob);
        loaded = partial.blob.size;
        this.setProgress(5, `Resuming download from ${Math.round(loaded / 1024 / 1024)}MB...`);
      }

      const response = await fetch(
        url,
        loaded > 0 ? { headers: { Range: `bytes=${loaded}-` } } : {},
      );
      if (!response.ok && response.status !== 206) {
        throw new Error(`Failed to fetch model from ${url} (Status: ${response.status})`);
      }

      let total = 0;
      if (response.status === 206) {
        // Server honored the Range header — keep the already-downloaded bytes.
        const contentRange = response.headers.get('content-range');
        if (contentRange) total = parseInt(contentRange.split('/')[1] || '0', 10);
      } else {
        // Server ignored Range (or no partial): restart from scratch.
        chunks = [];
        loaded = 0;
        total = parseInt(response.headers.get('content-length') || '0', 10);
        await this.deletePartialModelCache(url).catch(() => undefined);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Response body reader is not available');
      }

      let lastFlush = Date.now();
      let bytesSinceFlush = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          bytesSinceFlush += value.length;
          if (total) {
            const pct = Math.floor((loaded / total) * 50); // Download is 0-50%
            this.setProgress(
              pct + 5,
              `Downloading model (${Math.round(loaded / 1024 / 1024)}MB / ${Math.round(
                total / 1024 / 1024,
              )}MB)...`,
            );
          } else {
            this.setProgress(30, `Downloading model (${Math.round(loaded / 1024 / 1024)}MB)...`);
          }
          // Persist a resumable snapshot periodically (not on every chunk).
          if (bytesSinceFlush > 256 * 1024 * 1024 || Date.now() - lastFlush > 3000) {
            void this.savePartialModelCache(url, fileName, new Blob(chunks)).catch(() => undefined);
            bytesSinceFlush = 0;
            lastFlush = Date.now();
          }
        }
      }

      this.setProgress(55, `Loading model into ${this.backendLabel()} (30–90 s)...`);

      const modelBlob = new Blob(chunks);
      this.engine = await this.createEngine(modelBlob);

      this.setProgress(85, 'Caching model in browser storage...');
      await this.deletePartialModelCache(url).catch(() => undefined);
      void this.saveModelToCache(fileName, modelBlob).catch((cacheErr) =>
        console.warn(
          'Failed to cache model in IndexedDB (likely quota limit in incognito):',
          cacheErr,
        ),
      );

      this.markModelReady(fileName);
    } catch (err: any) {
      this.modelStatus.set('error');
      this.modelName.set('Error: ' + (err?.message ?? err));
      throw err;
    }
  }

  /**
   * Generates a response. `system` is the system prompt, `history` are prior
   * turns (user/assistant), and `userMsg` is the current user message.
   * `onToken` streams partial text; `done=true` fires once at the end.
   */
  /**
   * Runs `task` after every previously queued request, so the single engine
   * never receives overlapping generations. Every public generation API uses
   * this FIFO queue instead of failing with a "model busy" error.
   */
  private enqueue<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const run = () =>
      signal?.aborted ? Promise.reject(new DOMException('Aborted', 'AbortError')) : task();
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async generate(
    system: string,
    userMsg: string,
    history: ChatMessage[] = [],
    onToken: (partial: string, done: boolean, full: string) => void,
    signal?: AbortSignal,
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<string> {
    if (!this.engine) throw new Error('Model not loaded. Click "Load Model" first.');
    return this.enqueue(
      () =>
        this.generateInternal(system, userMsg, history, onToken, signal, maxOutputTokens, sampler),
      signal,
    );
  }

  private async generateInternal(
    system: string,
    userMsg: string,
    history: ChatMessage[],
    onToken: (partial: string, done: boolean, full: string) => void,
    signal?: AbortSignal,
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<string> {
    if (this.isBusy())
      throw new Error('Model is busy processing another request. Wait for it to finish.');

    this.isBusy.set(true);
    this.lastRequestTime = Date.now();

    const emitted = { value: false };
    try {
      return await this.withRetry(
        () =>
          this.runGeneration(
            system,
            userMsg,
            history,
            onToken,
            signal,
            emitted,
            maxOutputTokens,
            sampler,
          ),
        signal,
        () => emitted.value,
      );
    } finally {
      this.isBusy.set(false);
    }
  }

  /**
   * Backwards-compatible alias: `generate()` is now queued for all callers,
   * so interactive callers can simply await instead of receiving "model busy".
   */
  generateQueued(
    system: string,
    userMsg: string,
    history: ChatMessage[] = [],
    onToken: (partial: string, done: boolean, full: string) => void,
    signal?: AbortSignal,
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<string> {
    return this.generate(system, userMsg, history, onToken, signal, maxOutputTokens, sampler);
  }

  /**
   * Backwards-compatible alias of `generateInSession` (which is now queued).
   */
  generateInSessionQueued(
    sessionKey: string,
    system: string,
    userMsg: string,
    history: ChatMessage[] = [],
    onToken: (partial: string, done: boolean, full: string) => void,
    options: SessionOptions = {},
  ): Promise<string> {
    return this.generateInSession(sessionKey, system, userMsg, history, onToken, options);
  }

  /**
   * Multi-turn generation that reuses one live conversation per `sessionKey`.
   *
   * Unlike `generate()` (which rebuilds and re-prefills system + history on
   * every call), this keeps the LiteRT-LM `Conversation` (and therefore its
   * KV cache) alive between turns. On an SLM running on CPU/WebGPU this is
   * typically the single largest latency win for chat: follow-up turns only
   * pay for the new tokens, not for re-processing the whole context.
   *
   * `history` is only used to (re)build the conversation when a session is
   * created, compacted or recovered — never on the hot path.
   */
  async generateInSession(
    sessionKey: string,
    system: string,
    userMsg: string,
    history: ChatMessage[] = [],
    onToken: (partial: string, done: boolean, full: string) => void,
    options: SessionOptions = {},
  ): Promise<string> {
    if (!this.engine) throw new Error('Model not loaded. Click "Load Model" first.');
    return this.enqueue(
      () => this.generateInSessionInternal(sessionKey, system, userMsg, history, onToken, options),
      options.signal,
    );
  }

  private async generateInSessionInternal(
    sessionKey: string,
    system: string,
    userMsg: string,
    history: ChatMessage[],
    onToken: (partial: string, done: boolean, full: string) => void,
    options: SessionOptions = {},
  ): Promise<string> {
    if (this.isBusy())
      throw new Error('Model is busy processing another request. Wait for it to finish.');

    this.isBusy.set(true);
    this.lastRequestTime = Date.now();

    try {
      const { signal, maxOutputTokens, sampler, context } = options;
      const contextText = (context ?? '').trim();
      const message = contextText ? `${contextText}\n\n${userMsg}` : userMsg;
      const emitted = { value: false };

      let session = await this.getOrCreateSession(
        sessionKey,
        system,
        history,
        maxOutputTokens,
        sampler,
      );

      try {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const full = await this.streamConversation(
          session.conversation,
          message,
          onToken,
          signal,
          emitted,
        );
        session.turns.push({ role: 'user', content: message });
        session.turns.push({ role: 'assistant', content: full });
        await this.compactSession(sessionKey, session, maxOutputTokens, sampler);
        return full;
      } catch (err) {
        // A conversation that errored/aborted mid-turn has unknown state. Drop
        // it so the next call rebuilds cleanly from the caller's history.
        await this.dropSession(sessionKey, session);
        // Retry once on transient errors only when no partial output was shown
        // (avoids duplicated text). Aborts are re-thrown immediately.
        if (!(err instanceof DOMException && err.name === 'AbortError') && !emitted.value) {
          session = await this.getOrCreateSession(
            sessionKey,
            system,
            history,
            maxOutputTokens,
            sampler,
          );
          const full = await this.streamConversation(
            session.conversation,
            message,
            onToken,
            signal,
            emitted,
          );
          session.turns.push({ role: 'user', content: message });
          session.turns.push({ role: 'assistant', content: full });
          await this.compactSession(sessionKey, session, maxOutputTokens, sampler);
          return full;
        }
        throw err;
      }
    } finally {
      this.isBusy.set(false);
    }
  }

  /** Ends a live session, releasing its conversation (e.g. on chat clear/import). */
  async endSession(sessionKey: string): Promise<void> {
    await this.dropSession(sessionKey, this.sessions.get(sessionKey));
  }

  private async getOrCreateSession(
    sessionKey: string,
    system: string,
    history: ChatMessage[],
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<ConversationSession> {
    const existing = this.sessions.get(sessionKey);
    if (existing && existing.system === system) return existing;
    // First message in the session, or the stable system prompt changed.
    await this.dropSession(sessionKey, existing);
    const conversation = await this.createConversation(system, history, maxOutputTokens, sampler);
    const session: ConversationSession = { conversation, system, turns: [...history] };
    this.sessions.set(sessionKey, session);
    return session;
  }

  /**
   * Keeps a live conversation bounded: once it grows too long, rebuild it from
   * the most recent turns. Compaction is amortized (a few turns out of many),
   * so the KV cache is still reused for the vast majority of turns.
   */
  private async compactSession(
    sessionKey: string,
    session: ConversationSession,
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<void> {
    if (session.turns.length <= SESSION_MAX_TURNS) return;
    const keep = session.turns.slice(-SESSION_KEEP_TURNS);
    await this.dropSession(sessionKey, session);
    const conversation = await this.createConversation(
      session.system,
      keep,
      maxOutputTokens,
      sampler,
    );
    this.sessions.set(sessionKey, { conversation, system: session.system, turns: keep });
  }

  private async dropSession(sessionKey: string, session?: ConversationSession): Promise<void> {
    if (this.sessions.get(sessionKey) === session) this.sessions.delete(sessionKey);
    if (session) {
      try {
        await session.conversation.delete();
      } catch {
        /* best effort */
      }
    }
  }

  /** One full generation attempt (fresh conversation per call, like the old stateless API). */
  private async runGeneration(
    system: string,
    userMsg: string,
    history: ChatMessage[],
    onToken: (partial: string, done: boolean, full: string) => void,
    signal: AbortSignal | undefined,
    emitted: { value: boolean },
    maxOutputTokens?: number,
    sampler?: SamplerParams,
  ): Promise<string> {
    const conversation = await this.createConversation(system, history, maxOutputTokens, sampler);
    try {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return await this.streamConversation(conversation, userMsg, onToken, signal, emitted);
    } finally {
      void conversation.delete().catch(() => undefined);
    }
  }

  /**
   * Streams one user turn from a live conversation. On abort it calls the
   * conversation's native `cancel()` so the underlying WebGPU/WASM generation
   * is actually stopped (reader.cancel() alone only tears down the JS stream).
   */
  private async streamConversation(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    conversation: any,
    userMsg: string,
    onToken: (partial: string, done: boolean, full: string) => void,
    signal: AbortSignal | undefined,
    emitted?: { value: boolean },
  ): Promise<string> {
    const stream = conversation.sendMessageStreaming(userMsg);
    const reader = stream.getReader();
    let full = '';

    const onAbort = () => {
      try {
        conversation.cancel();
      } catch {
        /* best effort */
      }
      void reader.cancel().catch(() => undefined);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (done) break;
        const text = extractMessageText(value);
        if (text) {
          if (emitted) emitted.value = true;
          full += text;
          onToken(text, false, full);
        }
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }

    onToken('', true, full);
    return full;
  }

  private async withRetry(
    fn: () => Promise<string>,
    signal: AbortSignal | undefined,
    shouldAbortRetry: () => boolean,
  ): Promise<string> {
    const maxRetries = 2;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        // Never retry once partial output has been shown (avoids duplicated text).
        if (shouldAbortRetry() || attempt >= maxRetries) throw err;
        const delay = Math.pow(2, attempt) * 800;
        await new Promise((r) => setTimeout(r, delay));
        this.lastRequestTime = Date.now();
      }
    }
    throw lastError;
  }

  trimConversation(
    system: string,
    userMsg: string,
    history: ChatMessage[],
    maxTotalTokens?: number,
    reserveOutput = 256,
  ): ChatMessage[] {
    // Reserve room for the reply, the system prompt and RAG context so the
    // conversation history is not silently dropped when RAG is active.
    const window = Math.min(maxTotalTokens ?? 2048, this.contextWindow() || 8192);
    const maxInputTokens = Math.max(0, window - reserveOutput);
    const systemTokens = LlmService.estimateTokens(system);
    const userTokens = LlmService.estimateTokens(userMsg);
    let budget = maxInputTokens - systemTokens - userTokens;
    if (budget <= 0) return [];
    const trimmed: ChatMessage[] = [];
    for (let i = history.length - 1; i >= 0; i--) {
      const msg = history[i];
      const tokens = LlmService.estimateTokens(msg.content);
      if (tokens <= budget) {
        trimmed.unshift(msg);
        budget -= tokens;
      } else if (trimmed.length === 0) {
        // Keep the most recent turn even if it slightly exceeds the budget:
        // partial context is better than none for follow-up questions.
        trimmed.unshift(msg);
        break;
      } else {
        break;
      }
    }
    return trimmed;
  }

  static estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  private setProgress(pct: number, label: string) {
    this.progress.set({ pct, label });
  }

  /** Drops all live conversations (the engine is about to be replaced). */
  private async resetSessions(): Promise<void> {
    const sessions = [...this.sessions.values()];
    this.sessions.clear();
    for (const session of sessions) {
      try {
        await session.conversation.delete();
      } catch {
        /* best effort */
      }
    }
  }

  private detectWebGpu(): boolean {
    try {
      return typeof navigator !== 'undefined' && 'gpu' in navigator;
    } catch {
      return false;
    }
  }

  private backendLabel(): string {
    return this.supportsWebGpu() ? 'GPU' : 'CPU';
  }

  async hasCachedModel(): Promise<boolean> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readonly');
      const store = tx.objectStore('models');
      const request = store.get('cached_model');
      return new Promise((resolve) => {
        request.onsuccess = () => resolve(!!request.result);
        request.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  async clearModelCache(): Promise<void> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readwrite');
      const store = tx.objectStore('models');
      store.delete('cached_model');
      store.delete('cached_model_partial');
      return new Promise((resolve, reject) => {
        tx.oncomplete = () => {
          try {
            sessionStorage.removeItem('model_loaded_previously');
          } catch {
            /* best effort */
          }
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  async initModelFromCache(): Promise<boolean> {
    const cached = await this.getCachedModel();
    if (!cached) return false;

    this.modelStatus.set('loading');
    void this.resetSessions();
    this.setProgress(10, 'Found cached model. Initializing LiteRT-LM...');

    try {
      this.setProgress(40, `Loading cached model into ${this.backendLabel()}...`);
      const model =
        cached.buffer instanceof ArrayBuffer
          ? new Blob([new Uint8Array(cached.buffer)])
          : cached.buffer;
      this.engine = await this.createEngine(model);
      this.markModelReady(cached.name);
      return true;
    } catch (err: any) {
      // A MediaPipe-era `.task` model (or a corrupt cache entry) cannot load
      // with LiteRT-LM. Invalidate it so the user can pick a `.litertlm` model.
      console.warn('Cached model failed to load with LiteRT-LM — clearing cache:', err);
      await this.clearModelCache().catch(() => undefined);
      this.modelStatus.set('idle');
      this.modelName.set('No model loaded');
      return false;
    }
  }

  private openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('InesModelCacheDB', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('models')) {
          db.createObjectStore('models');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  private async getPartialModelCache(url: string): Promise<{ blob: Blob } | null> {
    try {
      const db = await this.openDB();
      return new Promise((resolve) => {
        const tx = db.transaction('models', 'readonly');
        const req = tx.objectStore('models').get('cached_model_partial');
        req.onsuccess = () => {
          const rec = req.result as { url?: string; buffer?: Blob } | undefined;
          resolve(
            rec && rec.url === url && rec.buffer instanceof Blob && rec.buffer.size > 0
              ? { blob: rec.buffer }
              : null,
          );
        };
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  private async savePartialModelCache(url: string, name: string, blob: Blob): Promise<void> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readwrite');
      tx.objectStore('models').put({ url, name, buffer: blob }, 'cached_model_partial');
      return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Transaction error'));
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  private async deletePartialModelCache(_url: string): Promise<void> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readwrite');
      tx.objectStore('models').delete('cached_model_partial');
      return new Promise((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      /* best effort */
    }
  }

  private async saveModelToCache(name: string, model: Blob): Promise<void> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readwrite');
      const store = tx.objectStore('models');
      store.put({ name, buffer: model }, 'cached_model');
      return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Transaction error'));
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  private async getCachedModel(): Promise<{ name: string; buffer: Blob | ArrayBuffer } | null> {
    try {
      const db = await this.openDB();
      const tx = db.transaction('models', 'readonly');
      const store = tx.objectStore('models');
      const request = store.get('cached_model');
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    } catch (e) {
      console.error('Failed to retrieve cached model from IndexedDB:', e);
      return null;
    }
  }
}
