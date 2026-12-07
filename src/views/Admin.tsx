import { useState } from 'react';
import { useApp } from '../store/AppContext';
import { buildInviteLink } from '../lib/invite';
import type { Role } from '../types';

export default function Admin() {
  const { db, me, generateCode, assignRole, setAdmin, deleteCommitment, deleteConsequence, holderOf } = useApp();
  const [standaloneFor, setStandaloneFor] = useState('');
  const [standaloneText, setStandaloneText] = useState('');
  const [standaloneCause, setStandaloneCause] = useState('');
  const { createStandaloneConsequence } = useApp();
  const [lastLink, setLastLink] = useState('');

  if (!me?.isAdmin) return <div style={{ maxWidth: 760, margin: '0 auto', padding: 12 }}><p>Admin only.</p></div>;

  const roles: Role[] = ['Scribe', 'Schmuck', 'Leader'];

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: 12 }}>
      <h2>Admin</h2>
      <div className="card">
        <b>Invite links (48h, multiple-use, link-only)</b>
        <p className="small">Generate a link and share it. Opening the link goes straight to Google sign-in — no code to type. Anyone with the link can join until expiry. No revoke.</p>
        <button className="primary" onClick={() => setLastLink(buildInviteLink(generateCode().plain ?? ''))}>Generate invite link</button>
        {lastLink && (
          <div className="row" style={{ marginTop: 8 }}>
            <a href={lastLink} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>Open invite link</a>
            <button onClick={() => navigator.clipboard?.writeText(lastLink)}>Copy link</button>
          </div>
        )}
        <ul>
          {db.codes.map((c) => <li key={c.id} className="small">{new Date(c.createdAt).toLocaleString()} — expires {new Date(c.expiresAt).toLocaleString()}</li>)}
        </ul>
      </div>
      <div className="card">
        <b>Roles (one holder each)</b>
        {roles.map((r) => (
          <div key={r} className="row" style={{ marginTop: 8 }}>
            <span style={{ width: 80 }}>{r}</span>
            <span className="small">{holderOf(r)?.displayName ?? '—'}</span>
            <span className="spacer" />
            <select value={holderOf(r)?.id ?? ''} onChange={(e) => assignRole(r, e.target.value || null)}>
              <option value="">— vacant —</option>
              {db.members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
            </select>
          </div>
        ))}
      </div>
      <div className="card">
        <b>Members</b>
        {db.members.map((m) => (
          <div key={m.id} className="row" style={{ marginTop: 8 }}>
            <span>{m.displayName} ({m.email})</span>
            <span className="spacer" />
            <label className="row"><input type="checkbox" checked={m.isAdmin} onChange={(e) => setAdmin(m.id, e.target.checked)} /> Admin</label>
          </div>
        ))}
      </div>
      <div className="card">
        <b>Standalone consequence (Admin)</b>
        <select value={standaloneFor} onChange={(e) => setStandaloneFor(e.target.value)}>
          <option value="">— assignee —</option>
          {db.members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
        </select>
        <input style={{ marginTop: 6 }} placeholder="Consequence" value={standaloneText} onChange={(e) => setStandaloneText(e.target.value)} />
        <input style={{ marginTop: 6 }} placeholder="Cause" value={standaloneCause} onChange={(e) => setStandaloneCause(e.target.value)} />
        <button className="primary" style={{ marginTop: 8 }} onClick={() => { if (standaloneFor) createStandaloneConsequence(standaloneFor, standaloneText, standaloneCause); }}>Create standalone</button>
      </div>
      <div className="card">
        <b>Edit / Delete (Scribe/Admin)</b>
        <p className="small">Commitments with consequences are blocked from deletion; consequences re-parent children to the deleted node's parent.</p>
        {db.commitments.map((c) => (
          <div key={c.id} className="row" style={{ marginTop: 6 }}><span>{c.text}</span><span className="spacer" /><button className="danger" onClick={() => deleteCommitment(c.id)}>Delete</button></div>
        ))}
        {db.consequences.map((s) => (
          <div key={s.id} className="row" style={{ marginTop: 6 }}><span>{s.consequenceText}</span><span className="spacer" /><button className="danger" onClick={() => deleteConsequence(s.id)}>Delete</button></div>
        ))}
      </div>
    </div>
  );
}
