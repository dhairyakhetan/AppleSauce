import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';

import { useUpdatesViewer } from '@/hooks/useUpdatesViewer';
import { SITE_UPDATES } from '@/content/site-updates';
import { markUpdatesSeen, newsText, readSeenUpdates, teamNews, type StaffTeam } from '@/lib/site-updates';

/* One small line of news at the top of a staff screen (2 Jan 2027). It replaces the "What's new" pop-up, which covered
   the page with up to ten cards, often about another team. Only the newest thing for this screen's own team is named;
   the rest waits on /updates. Opening it or closing it means the team's news so far has been seen. */

export function WhatsNewLineView({ text, to, onSeen }: { text: string; to: string; onSeen: () => void }) {
  return (
    <div role="region" aria-label="What is new" data-testid="whats-new-line" className="mb-4 flex min-h-12 items-center gap-1 rounded-[18px] bg-brand-subtle pl-4 pr-1 text-[14px] text-foreground">
      <p className="min-w-0 flex-1 py-2 leading-snug">
        <span className="font-bold">New:</span> {text}
      </p>
      <Link
        to={to}
        onClick={onSeen}
        aria-label={`See it: ${text}`}
        className="flex h-11 shrink-0 items-center rounded-full px-2.5 font-bold text-brand-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        See it
      </Link>
      <button
        type="button"
        onClick={onSeen}
        aria-label="Hide this news"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-warm-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function WhatsNewLine({ team }: { team: StaffTeam }) {
  const viewer = useUpdatesViewer();
  const [hidden, setHidden] = useState(false);
  const news = useMemo(() => teamNews(SITE_UPDATES, team, viewer, readSeenUpdates(), new Date()), [team, viewer]);
  if (hidden || news.length === 0) return null;
  return (
    <WhatsNewLineView
      text={newsText(news[0])}
      to={`/updates#${news[0].id}`}
      onSeen={() => {
        markUpdatesSeen(news.map((u) => u.id));
        setHidden(true);
      }}
    />
  );
}
