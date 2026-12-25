import { describe, expect, it } from 'vitest';
import { composeMailto, composePlainMessage, parseContactDraft, CONTACT_EMAIL } from './contact-draft';

const d = { name: 'Priya', contact: '98300 12345', message: 'Class 10 Maths & more\nnear Ballygunge' };

describe('contact draft', () => {
  it('builds the same mailto the form always opened', () => {
    const url = composeMailto('Finding a teacher', d);
    expect(url.startsWith(`mailto:${CONTACT_EMAIL}?subject=`)).toBe(true);
    expect(decodeURIComponent(url.split('subject=')[1].split('&body=')[0])).toBe('Shikshaq - Finding a teacher');
    expect(decodeURIComponent(url.split('&body=')[1])).toBe(`Name: Priya\nReach me on: 98300 12345\n\n${d.message}`);
  });

  it('gives the whole message as plain text, address included', () => {
    const t = composePlainMessage('A paper', d);
    expect(t).toContain(CONTACT_EMAIL);
    expect(t).toContain('Subject: Shikshaq - A paper');
    expect(t).toContain('Class 10 Maths & more');
  });

  it('restores a saved draft', () => {
    expect(parseContactDraft(JSON.stringify({ reason: 'paper', ...d }))).toEqual({ reason: 'paper', ...d });
  });

  it('gives nothing for empty, broken or blank saves', () => {
    expect(parseContactDraft(null)).toBeNull();
    expect(parseContactDraft('nope')).toBeNull();
    expect(parseContactDraft(JSON.stringify({ reason: 'paper', name: ' ', contact: '', message: '' }))).toBeNull();
  });
});
