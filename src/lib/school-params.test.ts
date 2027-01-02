import { describe, expect, it } from 'vitest';
import { readSchoolParams, setSchoolParams } from './school-params';

const known = ['Delhi Public School, Joka', 'Don Bosco School', "St. James' School"];

describe('schools in an address', () => {
  it('a name with a comma in it comes back whole', () => {
    const params = new URLSearchParams('filter_boards=ICSE');
    setSchoolParams(params, ['Delhi Public School, Joka', 'Don Bosco School']);
    const again = new URLSearchParams(params.toString());
    expect(readSchoolParams(again, known)).toEqual(['Delhi Public School, Joka', 'Don Bosco School']);
    expect(readSchoolParams(again, null)).toEqual(['Delhi Public School, Joka', 'Don Bosco School']);
    expect(again.get('filter_boards')).toBe('ICSE');
  });

  it('reads an older link with its schools joined by commas', () => {
    const old = new URLSearchParams({ filter_schools: "Don Bosco School,Delhi Public School, Joka,St. James' School" });
    expect(readSchoolParams(old, known)).toEqual(['Don Bosco School', 'Delhi Public School, Joka', "St. James' School"]);
  });

  it('an empty list takes the filter out of the address', () => {
    const params = new URLSearchParams('filter_schools=A&filter_schools=B');
    setSchoolParams(params, []);
    expect(params.toString()).toBe('');
  });
});
