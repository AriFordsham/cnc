import { useState } from 'react';
import { useApp } from '../store/AppContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export default function Join() {
  const { db, login } = useApp();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function google() {
    if (!supabase) { setError('Supabase not configured — use demo login below.'); return; }
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google' });
    if (error) setError(error.message);
  }

  return (
    <div style={{ maxWidth: 480, margin: '40px auto', padding: 12 }}>
      <h1>Commitments & Consequences</h1>
      <p>Google OAuth only. Members enter with an invite code on first login.</p>
      <div className="card">
        <label className="small">Invite code (first login)</label>
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XX" />
        <div style={{ marginTop: 8 }}>
          <button className="primary" onClick={google}>Sign in with Google</button>
        </div>
        {error && <p className="small">{error}</p>}
        <p className="small">After Google Auth, a valid (unexpired) code provisions your member row. Afterwards you just sign in with Google.{!isSupabaseConfigured && <span><b> Demo mode:</b> Supabase env is unset, so pick a demo member below.</span>}</p>
      </div>
      {!isSupabaseConfigured && (
        <div className="card">
          <b>Demo login</b>
          {db.members.map((m) => (
            <div key={m.id} className="row" style={{ marginTop: 8 }}>
              <span>{m.displayName} ({m.email}){m.isAdmin ? ' · Admin' : ''}</span>
              <span className="spacer" />
              <button onClick={() => login(m.id)}>Enter as {m.displayName}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
