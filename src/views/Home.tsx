import { useState } from 'react';
import { useApp } from '../store/AppContext';
import { chainOrdinal } from '../lib/chain';
import type { Commitment, Consequence } from '../types';

function StatusBadge({ status }: { status: Commitment['status'] }) {
  if (status === 'DONE') return <span className="badge done">👍 Done</span>;
  if (status === 'NOT_DONE') return <span className="badge notdone">👎 Not done</span>;
  return <span className="badge">Open</span>;
}

export default function Home() {
  const { db, me, updateStatus, createSelfCommitment } = useApp();
  const [text, setText] = useState('');
  if (!me) return null;
  const myC = db.commitments.filter((c) => c.memberId === me.id && !c.committed).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const myS = db.consequences.filter((s) => s.memberId === me.id && !s.committed).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  function reset(kind: 'COMMITMENT' | 'CONSEQUENCE', id: string) {
    updateStatus(kind, id, 'UNMARKED');
  }

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', padding: 12 }}>
      <h2>Home — {me.displayName}</h2>
      <p className="small">All uncommitted items (both UNMARKED and NOT_DONE). Oldest first.</p>
      <div className="card">
        <b>New self-commitment</b>
        <div className="row" style={{ marginTop: 8 }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Post notes by Friday" />
          <button className="primary" onClick={() => { createSelfCommitment(text); setText(''); }}>Add</button>
        </div>
      </div>
      <h3>Commitments — Not done</h3>
      {myC.filter((c) => c.status === 'NOT_DONE').map((c) => (
        <div key={c.id} className="card">
          <div className="row"><b>{c.text}</b><span className="spacer" /><StatusBadge status={c.status} /></div>
          <div className="row" style={{ marginTop: 6 }}>
            <button onClick={() => updateStatus('COMMITMENT', c.id, 'DONE')}>👍 Done</button>
            <button onClick={reset.bind(null, 'COMMITMENT', c.id)}>Reset to open</button>
          </div>
        </div>
      ))}
      <h3>Commitments — Open</h3>
      {myC.filter((c) => c.status === 'UNMARKED').map((c) => (
        <div key={c.id} className="card">
          <div className="row"><b>{c.text}</b><span className="spacer" /><StatusBadge status={c.status} /></div>
          <div className="row" style={{ marginTop: 6 }}>
            <button onClick={() => updateStatus('COMMITMENT', c.id, 'DONE')}>👍 Done</button>
            <button onClick={() => updateStatus('COMMITMENT', c.id, 'NOT_DONE')}>👎 Not done</button>
          </div>
        </div>
      ))}
      <h3>Consequences — Not done</h3>
      {myS.filter((s) => s.status === 'NOT_DONE').map((s) => (
        <ConsequenceCard key={s.id} s={s} onDone={() => updateStatus('CONSEQUENCE', s.id, 'DONE')} onReset={() => reset('CONSEQUENCE', s.id)} />
      ))}
      <h3>Consequences — Open</h3>
      {myS.filter((s) => s.status === 'UNMARKED').map((s) => (
        <ConsequenceCard key={s.id} s={s} onDone={() => updateStatus('CONSEQUENCE', s.id, 'DONE')} onNotDone={() => updateStatus('CONSEQUENCE', s.id, 'NOT_DONE')} />
      ))}
    </div>
  );
}

function ConsequenceCard({ s, onDone, onReset, onNotDone }: { s: Consequence; onDone: () => void; onReset?: () => void; onNotDone?: () => void }) {
  const { db } = useApp();
  const ordinal = chainOrdinal(s, db.consequences, db.commitments);
  return (
    <div className="card">
      <div className="row"><b>{s.consequenceText}</b><span className="spacer" /><span className="badge">{s.status}</span></div>
      {s.causeText ? <p className="small">Cause: {s.causeText}</p> : <p className="small">Linked consequence</p>}
      {ordinal && <span className="badge">{ordinal}</span>}
      <div className="row" style={{ marginTop: 6 }}>
        <button onClick={onDone}>👍 Done</button>
        {onNotDone && <button onClick={onNotDone}>👎 Not done</button>}
        {onReset && <button onClick={onReset}>Reset to open</button>}
      </div>
    </div>
  );
}
