import { describe, expect, it } from 'vitest';
import { ChatRequestError, buildChatHistory, findQuickAnswer, isChatBusyError } from './chat-client';
import { QUICK_RESPONSES } from './chat-quick-answers';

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

describe('findQuickAnswer', () => {
  const ask = (m: string) => findQuickAnswer(m, QUICK_RESPONSES);

  it('leaves a request for a teacher or a paper to the assistant', () => {
    expect(ask('I need an ICSE Maths teacher in Salt Lake for Class 9')).toBeNull();
    expect(ask('Past papers for ICSE')).toBeNull();
    expect(ask('Is it possible to learn physics near Behala?')).toBeNull();
    expect(ask('Is it possible to start next week?')).toBeNull();
    expect(ask('I need an accounts teacher')).toBeNull();
    expect(ask('An ICSE tutor near Garia please')).toBeNull();
  });

  it('still answers questions about the site at once', () => {
    expect(ask('Which boards do you support?')).toContain('ICSE/ISC, CBSE, IB, IGCSE');
    expect(ask('Is Shikshaq free?')).toContain('completely free');
    expect(ask('How are teachers checked?')).toContain('reads every application');
  });

  it('says that messaging a teacher needs a free sign-in', () => {
    expect(ask('Do I need an account to message a teacher?')).toContain('you sign in first');
    expect(ask('How do I contact a teacher?')).toContain('needs a free sign-in');
  });
});
