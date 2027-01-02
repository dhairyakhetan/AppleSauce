import { describe, expect, it } from 'vitest';
import { cleanIndianMobile, isIndianMobile } from '@/lib/phone';

/** What the box holds after typing one character at a time. */
const typed = (text: string) => [...text].reduce((value, ch) => cleanIndianMobile(value + ch), '');

describe('cleanIndianMobile', () => {
  it('drops +91, 91, 0 and 0091 in front, pasted or typed', () => {
    for (const text of ['+91 98300 12345', '919830012345', '09830012345', '00919830012345', '+91 098300 12345', '98300 12345']) {
      expect(cleanIndianMobile(text)).toBe('9830012345');
    }
    for (const text of ['+91 98300 12345', '09830012345', '9830012345']) expect(typed(text)).toBe('9830012345');
  });

  it('keeps a number that really starts with 91', () => {
    expect(typed('9198300123')).toBe('9198300123');
  });

  it('never cuts a half-typed +91 number down to a wrong one', () => {
    expect(isIndianMobile(cleanIndianMobile('+91 98300 1234'))).toBe(false);
  });

  it('refuses numbers that cannot be a mobile', () => {
    expect(isIndianMobile('0983001234')).toBe(false);
    expect(isIndianMobile('5830012345')).toBe(false);
    expect(isIndianMobile('9830012345')).toBe(true);
  });
});
