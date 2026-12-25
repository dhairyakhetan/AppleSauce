import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HANDOFF_TIMEOUT_MS, holdForPrerender, releasePrerender } from './prerender-handoff';

function fakeStyle() {
  const props: Record<string, string> = {};
  return {
    props,
    getPropertyValue: (p: string) => props[p] ?? '',
    setProperty: (p: string, v: string) => { props[p] = v; },
    removeProperty: (p: string) => { delete props[p]; },
  };
}

function setup(withBlock: boolean) {
  const block = { remove: vi.fn() };
  const root = { style: fakeStyle() } as unknown as HTMLElement & { style: ReturnType<typeof fakeStyle> };
  const doc = { getElementById: (id: string) => (id === 'prerender' && withBlock ? block : null) } as unknown as Pick<Document, 'getElementById'>;
  return { block, root, doc };
}

describe('prerender handoff', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    releasePrerender();
    vi.useRealTimers();
  });

  it('does nothing when there is no prerendered block', () => {
    const { root, doc } = setup(false);
    holdForPrerender(root, doc);
    expect(root.style.props).toEqual({});
  });

  it('keeps the block and holds #root out of sight until the app is drawn', () => {
    const { block, root, doc } = setup(true);
    holdForPrerender(root, doc);
    expect(block.remove).not.toHaveBeenCalled();
    expect(root.style.props.visibility).toBe('hidden');
    expect(root.style.props.position).toBe('absolute');
    releasePrerender();
    expect(block.remove).toHaveBeenCalledTimes(1);
    expect(root.style.props).toEqual({});
  });

  it('puts back any style #root already had', () => {
    const { root, doc } = setup(true);
    root.style.setProperty('top', '5px');
    holdForPrerender(root, doc);
    releasePrerender();
    expect(root.style.props).toEqual({ top: '5px' });
  });

  it('lets go on its own if the app is never drawn', () => {
    const { block, root, doc } = setup(true);
    holdForPrerender(root, doc);
    vi.advanceTimersByTime(HANDOFF_TIMEOUT_MS - 1);
    expect(block.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(block.remove).toHaveBeenCalledTimes(1);
    expect(root.style.props).toEqual({});
  });

  it('is safe to release twice, and the timer does not fire a second time', () => {
    const { block, root, doc } = setup(true);
    holdForPrerender(root, doc);
    releasePrerender();
    releasePrerender();
    vi.advanceTimersByTime(HANDOFF_TIMEOUT_MS * 2);
    expect(block.remove).toHaveBeenCalledTimes(1);
  });
});
