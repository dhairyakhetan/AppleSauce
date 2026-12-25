import { describe, expect, it } from 'vitest';
import { hasMarkupChars, plainTextHtml, sanitizeWith } from './safe-html';

/* DOMPurify needs a DOM; the node test environment has none. A stand-in that
   records what it was given is enough to pin which rule set is chosen. */
const recorder = () => {
  const calls: Array<{ dirty: string; config?: Record<string, unknown> }> = [];
  return { calls, sanitize: (dirty: string, config?: Record<string, unknown>) => (calls.push({ dirty, config }), `clean:${dirty}`) };
};

describe('plain text path (no library needed)', () => {
  it('knows which text has markup characters', () => {
    expect(hasMarkupChars('Plain words, one line.')).toBe(false);
    expect(hasMarkupChars('Tom & Jerry')).toBe(true);
    expect(hasMarkupChars('<p>x</p>')).toBe(true);
    expect(hasMarkupChars('5 < 6')).toBe(true);
  });

  it('turns new lines into breaks and escapes the closing angle bracket', () => {
    expect(plainTextHtml('one\ntwo')).toBe('one<br />two');
    expect(plainTextHtml('a > b')).toBe('a &gt; b');
  });

  it('can never produce a tag other than a break', () => {
    const out = plainTextHtml('no tags here > really\nsecond line');
    expect(out.replace(/<br \/>/g, '')).not.toMatch(/</);
  });
});

describe('sanitizeWith', () => {
  it('keeps the allowed-tag rules for html', () => {
    const p = recorder();
    sanitizeWith(p, '<p>hello</p>');
    expect(p.calls[0].config).toEqual({
      ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      ALLOWED_ATTR: ['href', 'target', 'rel'],
    });
  });

  it('allows only breaks for text that is not html', () => {
    const p = recorder();
    sanitizeWith(p, 'a < b\nc');
    expect(p.calls[0].dirty).toBe('a < b<br />c');
    expect(p.calls[0].config).toEqual({ ALLOWED_TAGS: ['br'] });
  });
});
