import { describe, expect, it } from 'vitest';
import { backTarget, profileLinkState } from './profile-back';

describe('profileLinkState', () => {
  it('remembers the list with its search and filters', () => {
    expect(profileLinkState('/all-tuition-teachers-in-kolkata', '?filter_subjects=Maths&q=sen')).toEqual({
      fromBrowse: '/all-tuition-teachers-in-kolkata?filter_subjects=Maths&q=sen',
    });
    expect(profileLinkState('/maths-tuition-teachers-in-kolkata', '')).toEqual({
      fromBrowse: '/maths-tuition-teachers-in-kolkata',
    });
    // The subject and area pages end in the area's name, not in "kolkata".
    expect(profileLinkState('/maths-tuition-teachers-in-salt-lake', '')).toEqual({
      fromBrowse: '/maths-tuition-teachers-in-salt-lake',
    });
  });

  it('remembers nothing off a list of teachers', () => {
    expect(profileLinkState('/', '')).toBeUndefined();
    expect(profileLinkState('/account', '?tab=saved')).toBeUndefined();
    expect(profileLinkState('/tuition-teachers/aroon', '')).toBeUndefined();
  });
});

describe('backTarget', () => {
  const state = { fromBrowse: '/all-tuition-teachers-in-kolkata?filter_subjects=Maths' };

  it('uses the browser history when the visitor came from our own list', () => {
    expect(backTarget(state, 3, '/all-tuition-teachers-in-kolkata')).toEqual({ kind: 'history' });
  });

  it('goes to the remembered list when the profile was opened fresh', () => {
    expect(backTarget(state, 0, '/all-tuition-teachers-in-kolkata')).toEqual({
      kind: 'path',
      to: '/all-tuition-teachers-in-kolkata?filter_subjects=Maths',
    });
  });

  it('goes to the full list when nothing was remembered', () => {
    expect(backTarget(null, 2, '/all-tuition-teachers-in-kolkata')).toEqual({ kind: 'path', to: '/all-tuition-teachers-in-kolkata' });
    expect(backTarget(undefined, undefined, '/all-tuition-teachers-in-kolkata')).toEqual({ kind: 'path', to: '/all-tuition-teachers-in-kolkata' });
  });

  it('does not trust a remembered address that leaves the site', () => {
    expect(backTarget({ fromBrowse: '//evil.example' }, 2, '/b')).toEqual({ kind: 'path', to: '/b' });
    expect(backTarget({ fromBrowse: 'https://evil.example' }, 2, '/b')).toEqual({ kind: 'path', to: '/b' });
  });
});
