/* The box a question's picture will fill, worked out from the size recorded for
   it (src/content/figure-dimensions.ts), so the space is held before the bytes
   arrive and the words below do not move. Pictures are shown at most this tall. */
export const FIGURE_MAX_HEIGHT = 300;

export interface FigureBox {
  /** Drawn width in px, at the 300px height cap. */
  width: number;
  aspectRatio: string;
}

/** Null when the size is not usable: the picture then sizes itself, as before. */
export function figureBox(dims: readonly [number, number] | undefined | null): FigureBox | null {
  if (!dims) return null;
  const [w, h] = dims;
  if (!(w > 0) || !(h > 0)) return null;
  return {
    width: Math.round(w * Math.min(1, FIGURE_MAX_HEIGHT / h)),
    aspectRatio: `${w} / ${h}`,
  };
}
