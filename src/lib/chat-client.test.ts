import { describe, expect, it } from 'vitest';
import { ChatRequestError, buildChatHistory, isChatBusyError } from './chat-client';

const turns = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 ? ('user' as const) : ('assistant' as const), content: `m${i}` }));

describe('buildChatHistory', () => {
  it('sends only the last five turns', () => {
    const out = buildChatHistory(turns(9));
    expect(out).toHaveLength(5);
    expect(out[0].parts[0].text).toBe('m4');
    expect(out[4].parts[0].text).toBe('m8');
  });
  it('sends a short thread whole, with the model role for assistant turns', () => {
    const out = buildChatHistory(turns(2));
    expect(out).toEqual([
      { role: 'model', parts: [{ text: 'm0' }] },
      { role: 'user', parts: [{ text: 'm1' }] },
    ]);
  });
});

describe('isChatBusyError', () => {
  it('recognises the slow-down answer only', () => {
    expect(isChatBusyError(new ChatRequestError('wait', 429))).toBe(true);
    expect(isChatBusyError(new ChatRequestError('bad', 500))).toBe(false);
    expect(isChatBusyError(new Error('x'))).toBe(false);
  });
});
