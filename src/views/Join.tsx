import { useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export default function Join() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function google() {
    if (!supabase) {
      setError(isSupabaseConfigured ? 'Sign-in unavailable.' : 'Supabase not configured — deployment misconfiguration. Contact admin.');
      return;
    }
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
          <button className="primary" onClick={google} disabled={!supabase}>Sign in with Google</button>
        </div>
        {error && <p className="small">{error}</p>}
        <p className="small">After Google Auth, a valid (unexpired) code provisions your member row. Afterwards you just sign in with Google.</p>
        {!supabase && <p className="small">Supabase is not configured (SPEC: Google OAuth only).</p>}
      </div>
    </div>
  );
}
