import { describe, expect, it } from 'vitest';
import { chatSubject, matchChatListings, type ChatListing } from './_chat-teachers';

describe('chatSubject', () => {
  it('uses the names on the site', () => {
    expect(chatSubject('Find a Maths teacher for Class 10')).toBe('Maths');
    expect(chatSubject('mathematics tutor')).toBe('Maths');
    expect(chatSubject('computer science teacher near Kasba')).toBe('Computers');
    expect(chatSubject('science teacher')).toBe('Science');
    expect(chatSubject('history tutor')).toBe('History & Civics');
    expect(chatSubject('hello')).toBeNull();
  });
});

describe('matchChatListings', () => {
  const row = (Slug: string, o: Partial<ChatListing>): ChatListing => ({
    Slug, Subjects: 'Maths', Area: 'Salt Lake', 'Classes Taught for Backend': '9, 10', 'School Boards Catered': 'ICSE/ISC, CBSE', ...o,
  });
  const rows = [
    row('a', {}),
    row('b', { Area: 'Alipore' }),
    row('c', { Area: 'New Alipore, Behala', 'Classes Taught for Backend': '11, 12' }),
    row('d', { Subjects: 'Home Science' }),
    row('e', { 'School Boards Catered': 'CBSE' }),
  ];
  const find = (m: string) => matchChatListings(m, chatSubject(m)!, rows).map((r) => r.Slug);

  it('keeps to the class, the board and the area that were asked for', () => {
    expect(find('Maths teacher')).toEqual(['a', 'b', 'c', 'e']);
    expect(find('I need an ICSE Maths teacher in Salt Lake for Class 9')).toEqual(['a']);
    expect(find('maths tutor for class XII in New Alipore')).toEqual(['c']);
    expect(find('maths teacher in Alipore')).toEqual(['b']);
  });

  it('shows nobody rather than somebody who does not fit', () => {
    expect(find('maths teacher class 12 in Salt Lake')).toEqual([]);
    expect(find('science teacher')).toEqual([]);
  });
});
