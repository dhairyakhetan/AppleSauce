import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { overlayPresses } from './use-toggle-relation';

describe('overlayPresses', () => {
  it('lays a press made after the request over the answer', () => {
    // The first load was sent at change 0; the person pressed A on at change 1.
    const answer = new Set(['B']);
    const pressed = new Map([['A', { on: true, gen: 1 }]]);
    expect([...overlayPresses(answer, pressed, 0)].sort()).toEqual(['A', 'B']);
  });

  it('lets a press off win too', () => {
    const answer = new Set(['A', 'B']);
    const pressed = new Map([['A', { on: false, gen: 2 }]]);
    expect([...overlayPresses(answer, pressed, 1)]).toEqual(['B']);
  });

  it('ignores presses the request already knew about', () => {
    const answer = new Set(['A']);
    const pressed = new Map([['A', { on: false, gen: 1 }]]);
    expect([...overlayPresses(answer, pressed, 1)]).toEqual(['A']);
  });
});
