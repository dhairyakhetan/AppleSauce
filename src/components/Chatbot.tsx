import { useState, useEffect, type ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { Loader2, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { useIsChromelessRoute } from '@/components/layout/AppShell';

/* The chat's launcher. Only this button is part of the app's first load; the
   panel (thread, composer, quick answers, teacher cards, the HTML cleaner) is
   its own chunk, fetched the first time the button is tapped (or while a finger
   or pointer is on its way to it). ChatPanel stays mounted after that, so the
   thread survives closing and reopening. */
const loadChatPanel = () => import('@/components/ChatPanel');
type PanelProps = { open: boolean; onClose: () => void };

export function Chatbot() {
  // Handoff O-011: the launcher yields entirely to the teacher profile's
  // floating WhatsApp contact bar rather than repositioning around it — two
  // stacked bottom-right FABs read as clutter, and the WhatsApp bar is the
  // page's one primary CTA.
  const location = useLocation();
  const hasFloatingCta = location.pathname.startsWith('/tuition-teachers/') && !location.pathname.endsWith('/whatsapp-click');
  // Same route-aware split as the toast (O-010): bottom nav vs chromeless
  // (auth, reader, wizard, admin).
  const chromeless = useIsChromelessRoute();
  const [isOpen, setIsOpen] = useState(false);
  // The panel component, once its chunk has arrived. It is then kept mounted
  // (it draws nothing while closed) so its thread is not lost. A chunk that
  // cannot be fetched leaves the chat closed and says so; the visitor can tap again.
  const [Panel, setPanel] = useState<ComponentType<PanelProps> | null>(null);
  // The launcher is fixed to the bottom-right on every page. On Home, the
  // overhanging SearchDesk's submit button lives in that same corner near
  // the top of the first fold, so the launcher used to sit on top of it
  // (z-40) and swallow the tap at 390px. Generalized fix: keep the launcher
  // hidden until the user has scrolled a little way down any page — it can
  // never cover a first-fold control anywhere, and stays visible once open.
  const [scrolledPastFold, setScrolledPastFold] = useState(false);
  // The launcher is also fixed at the same bottom-right screen coordinates
  // on every scrolling list (e.g. Browse's teacher cards). Whenever a card's
  // WhatsApp "Chat" pill happens to scroll into that region, the launcher
  // sat on top of it and actually intercepted the tap (elementFromPoint
  // returned the launcher's icon, not the button underneath) — a real
  // click-blocker, not just visual overlap. Fading it out and disabling
  // pointer-events while the page is actively scrolling closes that window;
  // it settles back to full opacity shortly after the scroll stops.
  const [isScrolling, setIsScrolling] = useState(false);
  useEffect(() => {
    let idleTimer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      setScrolledPastFold(window.scrollY > 280);
      setIsScrolling(true);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => setIsScrolling(false), 220);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      clearTimeout(idleTimer);
    };
  }, []);
  // The verifier and HOD screens have their own action bar at the bottom; on a
  // phone the launcher sat on top of "Ask the HOD" (7 Oct check). Work tools,
  // not a place to ask about tutors: no launcher there. The games team's pages too (the Chapters page's save bar).
  const onWorkTool = /^\/(checker|hod|games)(\/|$)/.test(location.pathname);
  const launcherVisible = (scrolledPastFold || isOpen) && !hasFloatingCta && !onWorkTool;

  const open = () => {
    setIsOpen(true);
    if (Panel) return;
    loadChatPanel().then(
      (m) => setPanel(() => m.default),
      () => {
        setIsOpen(false);
        toast.error('The chat did not load. Check your connection and tap it again.');
      },
    );
  };

  // Allow opening chatbot from outside (e.g. FAQ "Ask our AI assistant" link)
  useEffect(() => {
    window.addEventListener('shikshaq-open-chat', open);
    return () => window.removeEventListener('shikshaq-open-chat', open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Panel]);

  // While the chat is open the page does not scroll sideways or zoom. Both are put back the way they were when it
  // closes: the page's own setting is read before it is changed, so pinch-zoom works again after a chat.
  const showing = isOpen && Panel !== null;
  const arriving = isOpen && Panel === null;
  useEffect(() => {
    if (!showing) return;
    const viewport = document.querySelector('meta[name="viewport"]');
    const before = viewport?.getAttribute('content') ?? null;
    document.body.style.overflowX = 'hidden';
    viewport?.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
    return () => {
      document.body.style.overflowX = '';
      if (viewport && before !== null) viewport.setAttribute('content', before);
    };
  }, [showing]);

  return (
    <>
      {/* Handoff O-011: 52x52 bg-card disc (not the old solid-brand fill),
          right-4, route-aware bottom offset — desktop never has a bottom
          nav to clear, so it always gets the smaller offset there.

          It carries a focus ring like every other control: it is tabbable
          (tabIndex flips with launcherVisible) but was the one interactive
          element on the page that gave a keyboard user nothing back. Ring in
          brand-blue, because the button itself is brand orange and an orange
          ring on orange is not a ring. */}
      <button
        // A second tap while the panel is still on its way must not cancel the first one.
        onClick={() => {
          if (showing) setIsOpen(false);
          else if (!arriving) open();
        }}
        aria-busy={arriving || undefined}
        onPointerEnter={() => { void loadChatPanel().catch(() => {}); }}
        onFocus={() => { void loadChatPanel().catch(() => {}); }}
        onTouchStart={() => { void loadChatPanel().catch(() => {}); }}
        className={`fixed ${chromeless ? 'bottom-[calc(24px_+_env(safe-area-inset-bottom))]' : 'bottom-[calc(88px_+_env(safe-area-inset-bottom))]'} lg:bottom-[calc(24px_+_env(safe-area-inset-bottom))] right-4 z-40 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-brand text-brand-foreground shadow-[0_10px_26px_rgba(0,0,0,.22)] hover:-translate-y-0.5 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-[transform,box-shadow,opacity] duration-200 ${
          launcherVisible
            ? isScrolling && !isOpen
              ? 'opacity-30 scale-90 pointer-events-none'
              : 'opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
        aria-label="Ask AI"
        aria-hidden={!launcherVisible}
        tabIndex={launcherVisible ? 0 : -1}
      >
        {arriving ? (
          <Loader2 className="h-[22px] w-[22px] animate-spin" aria-hidden="true" />
        ) : (
          <MessageSquare className="h-[22px] w-[22px]" aria-hidden="true" />
        )}
      </button>

      {Panel && <Panel open={isOpen} onClose={() => setIsOpen(false)} />}
    </>
  );
}
