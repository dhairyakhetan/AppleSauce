import { describe, expect, it } from 'vitest';
import { createUploadMemory, fileSignature } from './upload-memory';

const f = (name: string, size = 10, lastModified = 1) => ({ name, size, lastModified });

describe('upload memory', () => {
  it('knows a file by name, size and last-modified together', () => {
    expect(fileSignature(f('a.jpg'))).toBe(fileSignature(f('a.jpg')));
    expect(fileSignature(f('a.jpg'))).not.toBe(fileSignature(f('a.jpg', 11)));
    expect(fileSignature(f('a.jpg'))).not.toBe(fileSignature(f('a.jpg', 10, 2)));
    expect(fileSignature(f('a.jpg'))).not.toBe(fileSignature(f('b.jpg')));
  });

  it('gives back what was stored for the same file, and nothing for another', () => {
    const m = createUploadMemory<string>();
    m.set(f('a.jpg'), 'path-a');
    expect(m.get(f('a.jpg'))).toBe('path-a');
    expect(m.get(f('a.jpg', 99))).toBeUndefined();
  });

  it('forgets everything when cleared', () => {
    const m = createUploadMemory<string>();
    m.set(f('a.jpg'), 'path-a');
    m.clear();
    expect(m.get(f('a.jpg'))).toBeUndefined();
  });
});
