import { describe, expect, it } from 'vitest';
import { extractFiltersFromQuery, extractNameFromQuery } from './searchKeywordExtractor';
import { teachersNamed } from './searchByName';

const subjects = ['Maths', 'Bengali', 'Sanskrit', 'Home Science', 'Computers', 'Social Studies', 'Science'].map((name) => ({
  name,
  slug: name.toLowerCase().replace(/\s+/g, '-'),
}));
const read = (q: string) => extractFiltersFromQuery(q, subjects);
const rest = (q: string) => extractNameFromQuery(q, read(q), subjects);

describe('what a typed teacher search means', () => {
  it.each(['home tuition', 'home tutor', 'at home'])('"%s" is home tuition, not Home Science', (q) => {
    expect(read(q)).toEqual({ placeOfTeaching: ["Student's Home"] });
    expect(rest(q)).toBe('');
  });

  it('"home science" is still the subject', () => {
    expect(read('home science')).toEqual({ subjects: ['Home Science'] });
    expect(read('maths home tutor')).toEqual({ subjects: ['Maths'], placeOfTeaching: ["Student's Home"] });
  });

  it('knows ISC', () => {
    expect(read('ISC maths')).toEqual({ subjects: ['Maths'], boards: ['ISC'] });
    expect(rest('ISC teachers')).toBe('');
  });

  it('"computer science" and "social science" do not switch on every science', () => {
    expect(read('computer science').subjects).toEqual(['Computers']);
    expect(read('social science').subjects).toEqual(['Social Studies']);
    expect(read('science').subjects).toEqual(['Science', 'Physics', 'Chemistry', 'Biology']);
  });

  it.each([
    ['class IX maths', ['9']],
    ['class 9 maths', ['9']],
    ['class 9-10', ['9', '10']],
    ['class xi and xii', ['11', '12']],
    ['classes 6 to 8', ['6', '7', '8']],
    ['maths 9-10', ['9', '10']],
    ['10th maths', ['10']],
  ])('reads the class in "%s"', (q, classes) => {
    expect(read(q).classes).toEqual(classes);
    expect(rest(q)).toBe('');
  });

  it('a name after "class" is not a class', () => {
    expect(read('class xavier').classes).toBeUndefined();
    expect(read('class 100').classes).toBeUndefined();
  });

  it('"west bengal board" is the State board, not Bengali', () => {
    expect(read('west bengal board')).toEqual({ boards: ['State'] });
    expect(rest('west bengal board maths')).toBe('');
    expect(read('teachers in west bengal').subjects).toBeUndefined();
    expect(read('bengali').subjects).toEqual(['Bengali']);
  });
});

describe('teachersNamed', () => {
  const list = [{ name: 'Sanskriti Roy' }, { name: 'Arjun Dutta' }, { name: 'Garima Hazra' }];
  it('finds the teacher whose name was typed', () => {
    expect(teachersNamed(list, 'Sanskriti Roy')).toEqual([list[0]]);
    expect(teachersNamed(list, 'garima')).toEqual([list[2]]);
    expect(teachersNamed(list, 'sanskriti r')).toEqual([list[0]]);
  });
  it('does not take a subject, or a name with a filter beside it, for a name', () => {
    expect(teachersNamed(list, 'sanskrit')).toEqual([]);
    expect(teachersNamed(list, 'sanskriti maths')).toEqual([]);
    expect(teachersNamed(list, 'ga')).toEqual([]);
  });
});
