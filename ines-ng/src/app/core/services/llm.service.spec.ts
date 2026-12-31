import { describe, it, expect } from 'vitest';
import { LlmService, ChatMessage } from './llm.service';

describe('LlmService — estimateTokens', () => {
  it('estimates ~4 characters per token', () => {
    expect(LlmService.estimateTokens('')).toBe(0);
    expect(LlmService.estimateTokens('abcd')).toBe(1);
    expect(LlmService.estimateTokens('abcdefgh')).toBe(2);
  });
});

describe('LlmService — trimConversation', () => {
  const svc = new LlmService();

  it('keeps all recent messages within budget, in order', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: 'aaaa' },
      { role: 'assistant', content: 'bbbb' },
      { role: 'user', content: 'cccc' },
    ];
    // 1 token each; budget of 10 tokens fits everything.
    expect(svc.trimConversation('', '', history, 10, 0)).toEqual(history);
  });

  it('drops oldest messages when the budget is exceeded', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: 'aaaaaaaa' }, // 2 tokens
      { role: 'assistant', content: 'bbbbbbbb' }, // 2 tokens
      { role: 'user', content: 'cccccccc' }, // 2 tokens
    ];
    // Budget of 4 tokens keeps only the two most recent messages.
    const trimmed = svc.trimConversation('', '', history, 4, 0);
    expect(trimmed.map((m) => m.content)).toEqual(['bbbbbbbb', 'cccccccc']);
  });

  it('returns an empty list when system+user already exceed the budget', () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'recent' }];
    const system = 'a'.repeat(1000); // 250 tokens — over any small budget
    expect(svc.trimConversation(system, 'b'.repeat(1000), history, 10, 0)).toEqual([]);
  });
});

describe('LlmService — generate guard rails', () => {
  it('throws when no model is loaded', async () => {
    const svc = new LlmService();
    await expect(svc.generate('system', 'hi', [], () => {})).rejects.toThrow(/Model not loaded/);
  });
});

describe('LlmService — persistent conversation sessions', () => {
  it('throws when no model is loaded', async () => {
    const svc = new LlmService();
    await expect(svc.generateInSession('chat', 'system', 'hi', [], () => {})).rejects.toThrow(
      /Model not loaded/,
    );
  });

  it('endSession is a no-op when the session does not exist', async () => {
    const svc = new LlmService();
    await expect(svc.endSession('missing')).resolves.toBeUndefined();
  });
});

describe('LlmService — global FIFO queue', () => {
  it('serializes concurrent generate calls instead of throwing "model busy"', async () => {
    const svc = new LlmService();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anySvc = svc as any;
    anySvc.engine = {};
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    anySvc.runGeneration = async (system: string) => {
      events.push(`start:${system}`);
      if (system === 'first') await gate;
      events.push(`end:${system}`);
      return system;
    };

    const first = svc.generate('first', 'a', [], () => {});
    const second = svc.generateQueued('second', 'b', [], () => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(['start:first']);

    release();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);
    expect(events).toEqual(['start:first', 'end:first', 'start:second', 'end:second']);
  });

  it('serializes session generations with stateless ones', async () => {
    const svc = new LlmService();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anySvc = svc as any;
    anySvc.engine = {};
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    anySvc.runGeneration = async () => {
      events.push('start:stateless');
      await gate;
      events.push('end:stateless');
      return 'one';
    };
    anySvc.getOrCreateSession = async () => ({ conversation: {}, system: 's', turns: [] });
    anySvc.streamConversation = async () => {
      events.push('start:session');
      events.push('end:session');
      return 'two';
    };
    anySvc.compactSession = async () => {};

    const first = svc.generate('s', 'a', [], () => {});
    const second = svc.generateInSessionQueued('chat', 's', 'b', [], () => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(['start:stateless']);

    release();
    await expect(Promise.all([first, second])).resolves.toEqual(['one', 'two']);
    expect(events).toEqual(['start:stateless', 'end:stateless', 'start:session', 'end:session']);
  });

  it('rejects a pre-aborted queued call without running it', async () => {
    const svc = new LlmService();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anySvc = svc as any;
    anySvc.engine = {};
    let called = false;
    anySvc.runGeneration = async () => {
      called = true;
      return 'x';
    };
    const controller = new AbortController();
    controller.abort();
    await expect(svc.generate('s', 'a', [], () => {}, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(called).toBe(false);
  });
});
