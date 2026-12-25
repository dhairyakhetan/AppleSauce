import { describe, expect, it } from 'vitest';
import { areaFromParam, withAreaParam } from './updates-area-param';

describe('areaFromParam', () => {
  const areas = ['hod', 'checker'] as const;
  it('reads a known area from the address', () => {
    expect(areaFromParam('hod', areas)).toBe('hod');
  });
  it('falls back to all for nothing, an unknown value or an area the visitor cannot see', () => {
    expect(areaFromParam(null, areas)).toBe('all');
    expect(areaFromParam('', areas)).toBe('all');
    expect(areaFromParam('games', areas)).toBe('all');
    expect(areaFromParam('toString', areas)).toBe('all');
  });
});

describe('withAreaParam', () => {
  it('sets the area and keeps other parameters', () => {
    expect(withAreaParam(new URLSearchParams('x=1'), 'hod').toString()).toBe('x=1&area=hod');
  });
  it('removes the parameter for all', () => {
    expect(withAreaParam(new URLSearchParams('area=hod&x=1'), 'all').toString()).toBe('x=1');
  });
  it('does not change the object it was given', () => {
    const current = new URLSearchParams('area=hod');
    withAreaParam(current, 'all');
    expect(current.get('area')).toBe('hod');
  });
});
