import { describe, expect, it } from 'vitest';
import { tidyBoards } from './teacher-options';

describe('tidyBoards', () => {
  it('spells ICSE the way the choices do, once', () => {
    expect(tidyBoards('ICSE/ISC, ICSE')).toBe('ICSE/ISC');
    expect(tidyBoards('ICSE, CBSE')).toBe('ICSE/ISC, CBSE');
    expect(tidyBoards('ICSE/ISC,CBSE')).toBe('ICSE/ISC, CBSE');
  });
  it('leaves every other board and an empty list alone', () => {
    expect(tidyBoards('IGCSE, IB, State')).toBe('IGCSE, IB, State');
    expect(tidyBoards('')).toBeNull();
    expect(tidyBoards(null)).toBeNull();
  });
});
