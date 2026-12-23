import { describe, expect, it } from 'vitest';
import { figureBox } from './figure-box';

describe('figureBox', () => {
  it('keeps a small picture at its own size', () => {
    expect(figureBox([200, 150])).toEqual({ width: 200, aspectRatio: '200 / 150' });
  });
  it('scales a tall picture down to the 300px height cap', () => {
    expect(figureBox([900, 1182])).toEqual({ width: 228, aspectRatio: '900 / 1182' });
  });
  it('leaves a wide, short picture at its width', () => {
    expect(figureBox([900, 68])?.width).toBe(900);
  });
  it('gives nothing when the size is not known or not usable', () => {
    expect(figureBox(undefined)).toBeNull();
    expect(figureBox([0, 10])).toBeNull();
    expect(figureBox([10, -1])).toBeNull();
  });
});
