import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { chainOrdinal } from '../lib/chain';
import type { MeetingDraft } from '../types';

function uid(prefix: string) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }

export default function Meeting() {
  const { db, me, roleOf, holderOf, openMeetingRow, openMeeting, finishMeeting, undoMeeting, drafts, setDraft } = useApp();
  const [confirmForce, setConfirmForce] = useState(false);
  const isScribe = me ? roleOf(me.id, 'Scribe') : false;
  const isSchmuck = me ? roleOf(me.id, 'Schmuck') : false;
  const canOpen = isScribe || isSchmuck;
  const isOpener = openMeetingRow ? openMeetingRow.openerId === me?.id : false;

  if (!me) return null;
  if (!canOpen && !isOpener) return <div style={{ maxWidth: 760, margin: '0 auto', padding: 12 }}><p>Meeting is visible only to the Scribe and Schmuck.</p></div>;

  if (!openMeetingRow) {
    // No open meeting — can open (role already checked)
    return (
      <div style={{ maxWidth: 760, margin: '0 auto', padding: 12 }}>
        <h2>Meeting</h2>
        <p>Opening the meeting flips all UNMARKED commitments & consequences to NOT_DONE (provisional until Finish).</p>
        <button className="primary" onClick={() => {
          const m = openMeeting(me.id);
          const snapshotC = db.commitments.filter((c) => c.status !== 'DONE').map((c) => c.id);
          const snapshotS = db.consequences.filter((s) => s.status !== 'DONE').map((s) => s.id);
          // After flip, NOT_DONE = snapshot; but capture committed=false NOT_DONE + flipped (all flipped are now NOT_DONE)
          setDraft(m.id, { meetingId: m.id, openerId: me.id, snapshotCommitmentIds: snapshotC, snapshotConsequenceIds: snapshotS, resolutions: {}, draftConsequences: [], standaloneConsequences: [], newCommitments: {}, screen: 1 });
        }}>Open meeting</button>
      </div>
    );
  }

  // There is an open meeting
  if (!isOpener) {
    const opener = holderOf('Scribe')?.id === openMeetingRow.openerId ? holderOf('Scribe') : holderOf('Schmuck');
    const openerName = db.members.find((m) => m.id === openMeetingRow.openerId)?.displayName ?? opener?.displayName ?? 'Someone';
    return (
      <div style={{ maxWidth: 760, margin: '0 auto', padding: 12 }}>
        <h2>Meeting already open</h2>
        <p>A meeting is already open by <b>{openerName}</b> since {new Date(openMeetingRow.openedAt).toLocaleString()}. Only the opener can view it (single-viewer).</p>
        <p>As a Scribe/Schmuck you may force-discard it (reverts the opening flip, drops their draft) and open a new one.</p>
        {!confirmForce ? (
          <button className="danger" onClick={() => setConfirmForce(true)}>Force discard & open</button>
        ) : (
          <div className="card">
            <p>Discard {openerName}'s meeting? Their draft will be lost.</p>
            <div className="row">
              <button className="danger" onClick={() => {
                const m = openMeeting(me.id, true);
                const snapshotC = db.commitments.filter((c) => c.status !== 'DONE').map((c) => c.id);
                const snapshotS = db.consequences.filter((s) => s.status !== 'DONE').map((s) => s.id);
                setDraft(m.id, { meetingId: m.id, openerId: me.id, snapshotCommitmentIds: snapshotC, snapshotConsequenceIds: snapshotS, resolutions: {}, draftConsequences: [], standaloneConsequences: [], newCommitments: {}, screen: 1 });
              }}>Yes, discard and open mine</button>
              <button onClick={() => setConfirmForce(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const draft: MeetingDraft | undefined = drafts[openMeetingRow.id];
  if (!draft) {
    // Recover draft snapshot from DB state (draft lost but meeting open) — snapshot from NOT_DONE items
    const snapshotC = db.commitments.filter((c) => c.status === 'NOT_DONE').map((c) => c.id);
    const snapshotS = db.consequences.filter((s) => s.status === 'NOT_DONE').map((s) => s.id);
    const fresh: MeetingDraft = { meetingId: openMeetingRow.id, openerId: me.id, snapshotCommitmentIds: snapshotC, snapshotConsequenceIds: snapshotS, resolutions: {}, draftConsequences: [], standaloneConsequences: [], newCommitments: {}, screen: 1 };
    setDraft(openMeetingRow.id, fresh);
    return <p style={{ padding: 12 }}>Preparing meeting draft…</p>;
  }

  return <MeetingFlow draft={draft} isScribe={isScribe} onFinish={() => finishMeeting(openMeetingRow.id, draft)} onUndo={() => undoMeeting(openMeetingRow.id)} />;
}

function MeetingFlow({ draft, isScribe, onFinish, onUndo }: { draft: MeetingDraft; isScribe: boolean; onFinish: () => void; onUndo: () => void }) {
  const { db, setDraft } = useApp();
  const [error, setError] = useState('');

  useEffect(() => {
    // persist screen changes etc. via setDraft already; this effect just no-ops to keep hook order stable
  }, [draft]);

  // Resolve snapshot items in order
  const snapshotItems = useMemo(() => {
    const cs = draft.snapshotCommitmentIds.map((id) => db.commitments.find((c) => c.id === id)).filter(Boolean);
    const ss = draft.snapshotConsequenceIds.map((id) => db.consequences.find((s) => s.id === id)).filter(Boolean);
    return { cs, ss };
  }, [draft, db]);

  const total = snapshotItems.cs.length + snapshotItems.ss.length;
  const resolved = Object.keys(draft.resolutions).length;
  const allResolved = total === 0 || resolved >= total;

  function update(patch: Partial<MeetingDraft>) {
    setDraft(draft.meetingId, { ...draft, ...patch });
  }

  function resolveConsequence(parentId: string, parentIsCommitment: boolean) {
    const item = parentIsCommitment ? db.commitments.find((c) => c.id === parentId) : db.consequences.find((s) => s.id === parentId);
    if (!item) return;
    const draftId = uid('dq');
    const dc = { id: draftId, parentCommitmentId: parentIsCommitment ? parentId : null, parentConsequenceId: parentIsCommitment ? null : parentId, consequenceText: '', causeText: null, memberId: item.memberId };
    update({
      draftConsequences: [...draft.draftConsequences, dc],
      resolutions: { ...draft.resolutions, [parentId]: { type: 'CONSEQUENCE', draftId } },
    });
  }

  function resolveDone(parentId: string) {
    update({ resolutions: { ...draft.resolutions, [parentId]: { type: 'DONE' } } });
  }

  function unresolve(parentId: string) {
    const r = draft.resolutions[parentId];
    const nextRes = { ...draft.resolutions };
    delete nextRes[parentId];
    const nextDrafts = r?.type === 'CONSEQUENCE' ? draft.draftConsequences.filter((d) => d.id !== r.draftId) : draft.draftConsequences;
    update({ resolutions: nextRes, draftConsequences: nextDrafts });
  }

  const draftById = useMemo(() => new Map(draft.draftConsequences.map((d) => [d.id, d])), [draft.draftConsequences]);

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: 12 }}>
      <h2>Meeting in progress</h2>
      <p className="small">Progress: {resolved} of {total} resolved (consequence or DONE). You must resolve every NOT_DONE item before Finish. Draft autosaves (§7).</p>
      <div className="row">
        <button className={draft.screen === 1 ? 'primary' : ''} onClick={() => update({ screen: 1 })}>1. Consequences</button>
        {isScribe && <button className={draft.screen === 2 ? 'primary' : ''} onClick={() => update({ screen: 2 })}>2. New commitments</button>}
        <span className="spacer" />
        <button className="danger" onClick={onUndo}>Undo meeting</button>
        <button className="primary" disabled={!allResolved} onClick={() => {
          // validate texts
          for (const dc of [...draft.draftConsequences, ...draft.standaloneConsequences]) {
            if (!dc.consequenceText.trim()) { setError('All consequences need a description.'); return; }
            if (dc.causeText === null && dc.parentCommitmentId === null && dc.parentConsequenceId === null) { setError('Standalone needs a cause.'); return; }
            if (dc.causeText !== null && !dc.causeText.trim()) { setError('Standalone needs a cause.'); return; }
          }
          try { onFinish(); } catch { setError('Meeting no longer exists (was force-discarded). Draft discarded.'); }
        }}>Finish meeting</button>
      </div>
      {error && <p className="small">{error}</p>}

      {draft.screen === 1 ? (
        <>
          <h3>Missed commitments</h3>
          {snapshotItems.cs.map((c) => {
            const r = draft.resolutions[c!.id];
            const dc = r?.type === 'CONSEQUENCE' ? draftById.get(r.draftId) : undefined;
            const assignee = db.members.find((m) => m.id === c!.memberId)?.displayName;
            return (
              <div key={c!.id} className="card">
                <b>{c!.text}</b> <span className="small">for {assignee}</span>
                {r?.type === 'DONE' && <span className="badge done">→ DONE</span>}
                {dc && <input style={{ marginTop: 6 }} placeholder="Consequence description" value={dc.consequenceText} onChange={(e) => update({ draftConsequences: draft.draftConsequences.map((d) => d.id === dc.id ? { ...d, consequenceText: e.target.value } : d) })} />}
                <div className="row" style={{ marginTop: 6 }}>
                  {!r && <><button onClick={() => resolveConsequence(c!.id, true)}>Assign consequence</button><button onClick={() => resolveDone(c!.id)}>Mark DONE instead</button></>}
                  {r && <button onClick={() => unresolve(c!.id)}>Undo resolution</button>}
                </div>
              </div>
            );
          })}
          <h3>Missed consequences</h3>
          {snapshotItems.ss.map((s) => {
            const r = draft.resolutions[s!.id];
            const dc = r?.type === 'CONSEQUENCE' ? draftById.get(r.draftId) : undefined;
            const assignee = db.members.find((m) => m.id === s!.memberId)?.displayName;
            const ordinal = chainOrdinal(s!, db.consequences, db.commitments);
            return (
              <div key={s!.id} className="card">
                <b>{s!.consequenceText}</b> <span className="small">for {assignee}</span> {ordinal && <span className="badge">{ordinal}</span>}
                {r?.type === 'DONE' && <span className="badge done">→ DONE</span>}
                {dc && <input style={{ marginTop: 6 }} placeholder="Consequence description" value={dc.consequenceText} onChange={(e) => update({ draftConsequences: draft.draftConsequences.map((d) => d.id === dc.id ? { ...d, consequenceText: e.target.value } : d) })} />}
                <div className="row" style={{ marginTop: 6 }}>
                  {!r && <><button onClick={() => resolveConsequence(s!.id, false)}>Assign consequence</button><button onClick={() => resolveDone(s!.id)}>Mark DONE instead</button></>}
                  {r && <button onClick={() => unresolve(s!.id)}>Undo resolution</button>}
                </div>
              </div>
            );
          })}
          <h3>Standalone consequences</h3>
          {draft.standaloneConsequences.map((dc) => (
            <div key={dc.id} className="card">
              <select value={dc.memberId} onChange={(e) => update({ standaloneConsequences: draft.standaloneConsequences.map((d) => d.id === dc.id ? { ...d, memberId: e.target.value } : d) })}>
                {db.members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
              </select>
              <input style={{ marginTop: 6 }} placeholder="Consequence" value={dc.consequenceText} onChange={(e) => update({ standaloneConsequences: draft.standaloneConsequences.map((d) => d.id === dc.id ? { ...d, consequenceText: e.target.value } : d) })} />
              <input style={{ marginTop: 6 }} placeholder="Cause" value={dc.causeText ?? ''} onChange={(e) => update({ standaloneConsequences: draft.standaloneConsequences.map((d) => d.id === dc.id ? { ...d, causeText: e.target.value } : d) })} />
              <button style={{ marginTop: 6 }} onClick={() => update({ standaloneConsequences: draft.standaloneConsequences.filter((d) => d.id !== dc.id) })}>Remove</button>
            </div>
          ))}
          <button onClick={() => update({ standaloneConsequences: [...draft.standaloneConsequences, { id: uid('dq'), parentCommitmentId: null, parentConsequenceId: null, consequenceText: '', causeText: '', memberId: db.members[0]?.id ?? '' }] })}>+ Add standalone</button>
        </>
      ) : (
        <>
          <h3>New commitments per member</h3>
          {db.members.map((m) => (
            <div key={m.id} className="card">
              <b>{m.displayName}</b>
              {(draft.newCommitments[m.id] ?? []).map((text, i) => (
                <div key={i} className="row" style={{ marginTop: 6 }}>
                  <input value={text} onChange={(e) => {
                    const arr = [...(draft.newCommitments[m.id] ?? [])];
                    arr[i] = e.target.value;
                    update({ newCommitments: { ...draft.newCommitments, [m.id]: arr } });
                  }} placeholder="Commitment text" />
                  <button onClick={() => {
                    const arr = (draft.newCommitments[m.id] ?? []).filter((_, j) => j !== i);
                    update({ newCommitments: { ...draft.newCommitments, [m.id]: arr } });
                  }}>×</button>
                </div>
              ))}
              <button style={{ marginTop: 6 }} onClick={() => update({ newCommitments: { ...draft.newCommitments, [m.id]: [...(draft.newCommitments[m.id] ?? []), ''] } })}>+ Add commitment for {m.displayName}</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
