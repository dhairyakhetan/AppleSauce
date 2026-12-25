import { describe, expect, it } from 'vitest';
import { paperTeacherPath } from './paper-teacher-path';

describe('paperTeacherPath', () => {
  it('sends a Class X ICSE Maths paper to the Maths teachers for class 10 and ICSE', () => {
    expect(paperTeacherPath('Mathematics', 'X', 'ICSE')).toBe(
      '/maths-tuition-teachers-in-kolkata?filter_classes=10&filter_boards=ICSE',
    );
  });

  it('leaves off a class or board the teachers filters do not know', () => {
    expect(paperTeacherPath('Mathematics', 'unknown', 'Board')).toBe('/maths-tuition-teachers-in-kolkata');
  });

  it('keeps a non-numeric class the filter knows', () => {
    expect(paperTeacherPath('Mathematics', 'UG', 'CBSE')).toContain('filter_classes=UG');
  });

  it('a subject with no page of its own goes to the filtered browse, never an invented route', () => {
    const path = paperTeacherPath('Statistics', 'XII', 'ISC');
    expect(path.startsWith('/all-tuition-teachers-in-kolkata?')).toBe(true);
    expect(new URLSearchParams(path.split('?')[1]).get('filter_subjects')).toBe('Statistics');
    expect(path).toContain('filter_classes=12');
    expect(path).toContain('filter_boards=ISC');
  });
});
