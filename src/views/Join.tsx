import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { captureInviteFromUrl, getRedirectTo } from '../lib/invite';

export default function Join() {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);

  async function google() {
    if (!supabase) {
      setError('Supabase not configured — deployment misconfiguration. Contact admin.');
      return;
    }
    setPending(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: getRedirectTo() },
    });
    if (error) {
      setError(error.message);
      setPending(false);
    }
  }

  useEffect(() => {
    // Link-only invites: capture ?invite= (or ?code=) before redirecting.
    captureInviteFromUrl();
    if (!supabase) { setPending(false); setError('Supabase not configured — deployment misconfiguration. Contact admin.'); return; }
    let cancelled = false;
    (async () => {
      // Unauthenticated access -> redirect straight to Google login.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        await google();
      } else {
        // OAuth completed; AppContext sync will provision the member row.
        // Stay pending so we don't flash a second login form.
        setPending(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ maxWidth: 480, margin: '40px auto', padding: 12 }}>
      <h1>Commitments & Consequences</h1>
      <div className="card">
        <p>{pending ? 'Redirecting to Google sign-in…' : 'Google OAuth only. Invites are link-only — open your invite link and continue.'}</p>
        {error && <p className="small">{error}</p>}
        {!pending || error ? (
          <div style={{ marginTop: 8 }}>
            <button className="primary" onClick={google}>Continue to Google</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
