import { forwardRef, useCallback, useRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import './games.css';

/*
 * Every games popup opens the same way: out of the button that opened it, growing from that button's place and size to
 * its own, and it closes back into that button (if the button is still on screen; otherwise it shrinks a little where it
 * is). A popup that opens by itself (the first-visit Details) grows in where it is. One motion for all of them
 * (`games-pop` in games.css), with less motion a plain fade (the site's rule in index.css).
 *
 * A popup that only asks yes or no (`from="slide"`: Drop your changes?, Reset progress?, Do you want to close this page?)
 * does not grow out of its button: it rises a little and fades in, the site's own dialog motion (owner, 20 December 2026).
 *
 * The button is the last thing pressed (pointer, Enter or Space), noted for the whole page. A press on a menu item or a
 * dropdown option counts as a press on the menu's own button, as the item is gone once the menu closes.
 */

const PRESSABLE = 'button, a[href], [role="menuitem"], [role="option"], [role="tab"], [role="listbox"], input, label';
/** A popup that opens this long after the press still opens from its button (the button may wait on the database). */
const STILL_THERE_MS = 10_000;
/** ...or from where the button was, when the press took it off the page (Get questions turns into "Finding batches"). */
const GONE_MS = 4_000;

let pressed: { el: Element; rect: DOMRect; at: number } | null = null;

/** The button a menu item or a dropdown option belongs to: the trigger that names the menu in its aria-controls. */
function buttonOf(el: Element): Element {
  const id = el.closest('[data-radix-popper-content-wrapper]')?.firstElementChild?.id;
  if (!id) return el;
  return document.querySelector(`[aria-controls="${CSS.escape(id)}"]`) ?? el;
}
function note(e: Event) {
  const el = (e.target as Element | null)?.closest?.(PRESSABLE);
  if (!el) { if (e.type === 'pointerdown') pressed = null; return; } // a press on nothing in particular: no button to open from
  const from = buttonOf(el);
  pressed = { el: from, rect: from.getBoundingClientRect(), at: performance.now() };
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', note, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') note(e); }, true);
}

/** Where a button is on screen now, if it is (and not scrolled away or hidden). */
function onScreen(el: Element | null): DOMRect | null {
  if (!el?.isConnected) return null;
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  return r.width && r.height && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw ? r : null;
}

/** The button just pressed and where it is, or null when nothing was pressed lately. */
function opener(): { el: Element | null; rect: DOMRect } | null {
  if (!pressed) return null;
  const age = performance.now() - pressed.at;
  const now = age < STILL_THERE_MS ? onScreen(pressed.el) : null;
  if (now) return { el: pressed.el, rect: now };
  return age < GONE_MS ? { el: null, rect: pressed.rect } : null;
}

/** Sets where the popup starts from (and closes to): the button's centre and size, or, with none, its own place, a little smaller. */
function aim(el: HTMLElement, from: DOMRect | null) {
  // the popup is centred on its own left and top (translate -50%), so they are its centre on screen
  const cx = el.offsetLeft;
  const cy = el.offsetTop;
  const w = el.offsetWidth || 1;
  const s = from ? Math.min(0.85, Math.max(0.12, from.width / w)) : 0.9;
  el.style.setProperty('--pop-x', from ? `${Math.round(from.left + from.width / 2 - cx)}px` : '0px');
  el.style.setProperty('--pop-y', from ? `${Math.round(from.top + from.height / 2 - cy)}px` : '0px');
  el.style.setProperty('--pop-s', String(s));
}

type Props = ComponentPropsWithoutRef<typeof DialogContent> & {
  /** `button` (the default): out of the button just pressed. `here`: it opened by itself, so it grows in where it is.
   * `slide`: a yes or no question, which rises and fades in (the site's dialog motion). */
  from?: 'button' | 'here' | 'slide';
};

/** The games pages' popup: the site's dialog, opening out of its button and closing back into it. */
export const Popup = forwardRef<ElementRef<typeof DialogContent>, Props>(({ className, from = 'button', ...props }, ref) => {
  const mode = useRef(from);
  mode.current = from;
  const outer = useRef(ref);
  outer.current = ref;
  const watch = useRef<MutationObserver | null>(null);
  const attach = useCallback((el: HTMLDivElement | null) => {
    watch.current?.disconnect();
    watch.current = null;
    const r = outer.current;
    if (typeof r === 'function') r(el); else if (r) r.current = el;
    if (!el) return;
    let button: Element | null = null;
    const open = () => {
      const o = mode.current === 'here' ? null : opener();
      button = o?.el ?? null;
      aim(el, o?.rect ?? null);
    };
    open();
    // closing: back into its button if that is still on screen; opened again mid-way: from the button pressed now
    watch.current = new MutationObserver(() => { if (el.dataset.state === 'closed') aim(el, onScreen(button)); else open(); });
    watch.current.observe(el, { attributes: true, attributeFilter: ['data-state'] });
  }, []);
  if (from === 'slide') return <DialogContent ref={ref} className={className} {...props} />;
  return <DialogContent ref={attach} className={cn('games-pop', className)} {...props} />;
});
Popup.displayName = 'Popup';

/** How long a popup takes to open (`games-pop-in`): a puzzle in one is drawn after it. */
export const POP_MS = 320;
