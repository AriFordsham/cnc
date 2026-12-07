import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { chainOrdinal } from '../lib/chain';

const PAGE = 50;

export default function Feed() {
  const { db, me } = useApp();
  const sorted = useMemo(() => [...db.feed].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [db.feed]);
  const [visible, setVisible] = useState(PAGE);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = sorted.slice(Math.max(0, sorted.length - visible));

  // Newest at bottom, start pinned to bottom (R15)
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown.length]);

  function onScroll() {
    const el = scrollRef.current;
    if (el && el.scrollTop < 40 && visible < sorted.length) {
      setVisible((v) => Math.min(v + PAGE, sorted.length));
    }
  }

  function nameOf(id: string) { return db.members.find((m) => m.id === id)?.displayName ?? 'Unknown'; }

  return (
    <div className="feed-scroll">
      <h2>Feed</h2>
      <p className="small">Ascending, newest at bottom. Scroll up to load older. Showing {shown.length} of {sorted.length}.</p>
      <div ref={scrollRef} onScroll={onScroll} style={{ height: 'calc(100vh - 160px)', overflowY: 'auto' }}>
        {shown.map((f) => {
          if (f.kind === 'MEETING') {
            return (
              <div key={f.id} className="bubble" style={{ maxWidth: '100%' }}>
                <b>Meeting — {nameOf(f.authorId)} — {new Date(f.createdAt).toLocaleString()}</b>
                {f.consequenceIds.map((id) => <ConsequenceLine key={id} id={id} />)}
                {f.commitmentIds.map((id) => <CommitmentLine key={id} id={id} />)}
              </div>
            );
          }
          return (
            <div key={f.id} className={`bubble ${f.authorId === me?.id ? 'mine' : ''}`}>
              <div className="row"><b>{nameOf(f.authorId)}</b><span className="small">{new Date(f.createdAt).toLocaleString()}</span></div>
              {f.commitmentIds.map((id) => <CommitmentLine key={id} id={id} />)}
              {f.consequenceIds.map((id) => <ConsequenceLine key={id} id={id} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Badge({ status }: { status: string }) {
  if (status === 'DONE') return <span className="badge done">👍</span>;
  if (status === 'NOT_DONE') return <span className="badge notdone">👎</span>;
  return null;
}

function CommitmentLine({ id }: { id: string }) {
  const { db } = useApp();
  const c = db.commitments.find((x) => x.id === id);
  if (!c) return <div className="small">(deleted commitment)</div>;
  const assignee = db.members.find((m) => m.id === c.memberId)?.displayName;
  return <div>→ <b>{c.text}</b> <span className="small">for {assignee}</span> <Badge status={c.status} /></div>;
}

function ConsequenceLine({ id }: { id: string }) {
  const { db } = useApp();
  const s = db.consequences.find((x) => x.id === id);
  if (!s) return <div className="small">(deleted consequence)</div>;
  const assignee = db.members.find((m) => m.id === s.memberId)?.displayName;
  const ordinal = chainOrdinal(s, db.consequences, db.commitments);
  return (
    <div>
      → <b>{s.consequenceText}</b> <span className="small">for {assignee}</span> {ordinal && <span className="badge">{ordinal}</span>} <Badge status={s.status} />
      {s.causeText && <div className="small">Cause: {s.causeText}</div>}
    </div>
  );
}
