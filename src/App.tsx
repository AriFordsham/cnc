import { useState } from 'react';
import { useApp } from './store/AppContext';
import Join from './views/Join';
import Home from './views/Home';
import Feed from './views/Feed';
import Meeting from './views/Meeting';
import Admin from './views/Admin';

type Tab = 'HOME' | 'FEED' | 'MEETING' | 'ADMIN';

export default function App() {
  const { me, logout, roleOf } = useApp();
  const [tab, setTab] = useState<Tab>('HOME');

  if (!me) return <Join />;

  const canSeeMeeting = roleOf(me.id, 'Scribe') || roleOf(me.id, 'Schmuck');
  const canSeeAdmin = me.isAdmin;

  return (
    <div>
      <nav className="top">
        <b>Commitments & Consequences</b>
        <span className="small">{me.displayName}</span>
        <span className="spacer" />
        <button className={tab === 'HOME' ? 'active' : ''} onClick={() => setTab('HOME')}>Home</button>
        <button className={tab === 'FEED' ? 'active' : ''} onClick={() => setTab('FEED')}>Feed</button>
        {canSeeMeeting && <button className={tab === 'MEETING' ? 'active' : ''} onClick={() => setTab('MEETING')}>Meeting</button>}
        {canSeeAdmin && <button className={tab === 'ADMIN' ? 'active' : ''} onClick={() => setTab('ADMIN')}>Admin</button>}
        <button onClick={logout}>Log out</button>
      </nav>
      {import.meta.env.DEV && <div style={{ padding: 12 }} className="small">Dev mode (local store) — configure VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY for live Supabase.</div>}
      {tab === 'HOME' && <Home />}
      {tab === 'FEED' && <Feed />}
      {tab === 'MEETING' && <Meeting />}
      {tab === 'ADMIN' && <Admin />}
    </div>
  );
}
