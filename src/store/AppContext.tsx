import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Commitment, Consequence, FeedMessage, InviteCode, Meeting, MeetingDraft, Member, Role, RoleAssignment, Status } from '../types';
import { supabase } from '../lib/supabase';
import { captureInviteFromUrl, clearStoredInvite, getStoredInvite } from '../lib/invite';

const LS_KEY = 'cnc-db-v1';
const LS_AUTH = 'cnc-auth-v1';
const LS_DRAFTS = 'cnc-drafts-v1';

interface Db {
  members: Member[];
  roles: RoleAssignment[];
  commitments: Commitment[];
  consequences: Consequence[];
  meetings: Meeting[];
  feed: FeedMessage[];
  codes: InviteCode[];
}

function emptyDb(): Db {
  return { members: [], roles: [], commitments: [], consequences: [], meetings: [], feed: [], codes: [] };
}

function loadDb(): Db {
  // No seeded members (SPEC: Google OAuth only). Fresh browsers start empty;
  // any LS from a prior build is discarded if it contains legacy demo ids.
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Db;
      if (parsed.members.some((m) => m.id === 'm-admin')) {
        localStorage.removeItem(LS_KEY);
        localStorage.removeItem(LS_AUTH);
        return emptyDb();
      }
      return parsed;
    }
  } catch { /* ignore */ }
  return emptyDb();
}

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const AppCtx = createContext<{
  db: Db;
  me: Member | null;
  login: (memberId: string) => void;
  logout: () => void;
  roleOf: (memberId: string, role: Role) => boolean;
  holderOf: (role: Role) => Member | null;
  updateStatus: (kind: 'COMMITMENT' | 'CONSEQUENCE', id: string, status: Status) => void;
  createSelfCommitment: (text: string) => void;
  createStandaloneConsequence: (memberId: string, consequenceText: string, causeText: string) => void;
  generateCode: () => InviteCode;
  redeemCode: (code: string) => boolean;
  assignRole: (role: Role, memberId: string | null) => void;
  deleteCommitment: (id: string) => void;
  deleteConsequence: (id: string) => void;
  setAdmin: (memberId: string, isAdmin: boolean) => void;
  drafts: Record<string, MeetingDraft>;
  setDraft: (meetingId: string, draft: MeetingDraft | null) => void;
  openMeeting: (openerId: string, force?: boolean) => Meeting;
  finishMeeting: (meetingId: string, draft: MeetingDraft) => void;
  undoMeeting: (meetingId: string) => void;
  getMeeting: (id: string) => Meeting | undefined;
  openMeetingRow: Meeting | null;
} | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Db>(loadDb);
  const [meId, setMeId] = useState<string | null>(() => localStorage.getItem(LS_AUTH));
  const [drafts, setDrafts] = useState<Record<string, MeetingDraft>>(() => {
    try { return JSON.parse(localStorage.getItem(LS_DRAFTS) ?? '{}'); } catch { return {}; }
  });

  useEffect(() => { localStorage.setItem(LS_KEY, JSON.stringify(db)); }, [db]);
  useEffect(() => {
    if (meId) localStorage.setItem(LS_AUTH, meId); else localStorage.removeItem(LS_AUTH);
  }, [meId]);
  useEffect(() => { localStorage.setItem(LS_DRAFTS, JSON.stringify(drafts)); }, [drafts]);

  // Bridge Supabase Google session -> local member row (invite link provisioning).
  useEffect(() => {
    captureInviteFromUrl();
    const client = supabase;
    if (!client) return;
    let cancelled = false;
    const sync = async () => {
      const { data } = await client.auth.getSession();
      const user = data.session?.user;
      if (!user || cancelled) return;
      const fetchMember = async () => {
        const { data: row } = await client.from('members').select('*').eq('auth_user_id', user.id).maybeSingle();
        return row as { id: string; email: string; display_name: string; is_admin: boolean } | null;
      };
      let row = await fetchMember();
      if (!row) {
        const invite = getStoredInvite();
        if (invite) {
          const { error } = await client.functions.invoke('meeting', { body: { action: 'validate-code', code: invite } });
          if (!error) {
            clearStoredInvite();
            row = await fetchMember();
          } else {
            clearStoredInvite();
          }
        }
      }
      if (!row || cancelled) return;
      const member: Member = { id: row.id, email: row.email, displayName: row.display_name, isAdmin: row.is_admin };
      setDb((prev) => prev.members.some((m) => m.id === member.id) ? prev : { ...prev, members: [...prev.members, member] });
      setMeId(member.id);
    };
    sync();
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (session?.user) sync();
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, []);

  const me = useMemo(() => db.members.find((m) => m.id === meId) ?? null, [db.members, meId]);

  const roleOf = useCallback((memberId: string, role: Role) => db.roles.some((r) => r.role === role && r.memberId === memberId), [db.roles]);
  const holderOf = useCallback((role: Role) => {
    const r = db.roles.find((x) => x.role === role);
    return db.members.find((m) => m.id === r?.memberId) ?? null;
  }, [db.roles, db.members]);

  const openMeetingRow = useMemo(() => db.meetings.find((m) => m.status === 'OPEN') ?? null, [db.meetings]);

  const ctxValue = useMemo(() => ({
    db, me,
    login: (_memberId: string) => {
      // No arbitrary login — auth is Google OAuth + Supabase only (SPEC §2).
      throw new Error('Login unavailable — use Google OAuth');
    },
    logout: () => { setMeId(null); if (supabase) void supabase.auth.signOut(); },
    roleOf, holderOf,
    updateStatus: (kind: 'COMMITMENT' | 'CONSEQUENCE', id: string, status: Status) => {
      // Permission enforcement mirrors SPEC §3 (client-side; server RLS mirrors this):
      // owner can update own; Scribe/Admin can update others; Schmuck only own (meeting resolution goes via Finish).
      if (!me) return;
      const isScribe = db.roles.some((r) => r.role === 'Scribe' && r.memberId === me.id);
      const isAdmin = me.isAdmin;
      setDb((d) => {
        if (kind === 'COMMITMENT') {
          const item = d.commitments.find((c) => c.id === id);
          if (!item) return d;
          if (item.committed) return d; // frozen after a committed meeting (R13)
          const own = item.memberId === me.id;
          if (!own && !isScribe && !isAdmin) return d;
          return { ...d, commitments: d.commitments.map((c) => c.id === id ? { ...c, status } : c) };
        }
        const item = d.consequences.find((c) => c.id === id);
        if (!item) return d;
        if (item.committed) return d;
        const own = item.memberId === me.id;
        if (!own && !isScribe && !isAdmin) return d;
        return { ...d, consequences: d.consequences.map((c) => c.id === id ? { ...c, status } : c) };
      });
    },
    createSelfCommitment: (text: string) => {
      if (!me || !text.trim()) return;
      const c: Commitment = { id: uid('c'), memberId: me.id, text: text.trim(), status: 'UNMARKED', createdBy: me.id, createdAt: new Date().toISOString(), meetingId: null, committed: false };
      setDb((d) => ({
        ...d,
        commitments: [...d.commitments, c],
        feed: [...d.feed, { id: uid('f'), authorId: me.id, kind: 'COMMITMENT', meetingId: null, createdAt: c.createdAt, commitmentIds: [c.id], consequenceIds: [] }],
      }));
    },
    createStandaloneConsequence: (memberId: string, consequenceText: string, causeText: string) => {
      if (!me || !consequenceText.trim() || !causeText.trim()) return;
      const s: Consequence = { id: uid('sq'), memberId, consequenceText: consequenceText.trim(), causeText: causeText.trim(), status: 'UNMARKED', parentCommitmentId: null, parentConsequenceId: null, createdBy: me.id, createdAt: new Date().toISOString(), meetingId: null, committed: false };
      setDb((d) => ({
        ...d,
        consequences: [...d.consequences, s],
        feed: [...d.feed, { id: uid('f'), authorId: me.id, kind: 'CONSEQUENCE', meetingId: null, createdAt: s.createdAt, commitmentIds: [], consequenceIds: [s.id] }],
      }));
    },
    generateCode: () => {
      const plain = Array.from({ length: 10 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 33)]).join('');
      const code: InviteCode = { id: uid('code'), plain, createdBy: me!.id, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString() };
      setDb((d) => ({ ...d, codes: [...d.codes, code] }));
      return code;
    },
    redeemCode: (code: string) => {
      const c = code.trim().toUpperCase().replace(/-/g, '');
      const now = Date.now();
      return db.codes.some((x) => x.plain?.toUpperCase() === c && new Date(x.expiresAt).getTime() > now);
    },
    assignRole: (role: Role, memberId: string | null) => {
      if (!me) return;
      setDb((d) => {
        const others = d.roles.filter((r) => r.role !== role);
        const next = memberId ? [...others, { id: uid('role'), role, memberId, assignedBy: me.id, assignedAt: new Date().toISOString() }] : others;
        return { ...d, roles: next };
      });
    },
    deleteCommitment: (id: string) => {
      setDb((d) => {
        // Blocked if consequences still link to it (D5)
        if (d.consequences.some((s) => s.parentCommitmentId === id)) return d;
        return {
          ...d,
          commitments: d.commitments.filter((c) => c.id !== id),
          feed: d.feed.map((f) => ({ ...f, commitmentIds: f.commitmentIds.filter((x) => x !== id) })).filter((f) => f.commitmentIds.length + f.consequenceIds.length > 0),
        };
      });
    },
    deleteConsequence: (id: string) => {
      setDb((d) => {
        const target = d.consequences.find((s) => s.id === id);
        if (!target) return d;
        // Re-parent children to target's parent (D5)
        const reparented = d.consequences.map((s) => {
          if (s.parentConsequenceId !== id) return s;
          return { ...s, parentCommitmentId: target.parentCommitmentId, parentConsequenceId: target.parentConsequenceId };
        });
        return {
          ...d,
          consequences: reparented.filter((s) => s.id !== id),
          feed: d.feed.map((f) => ({ ...f, consequenceIds: f.consequenceIds.filter((x) => x !== id) })).filter((f) => f.commitmentIds.length + f.consequenceIds.length > 0),
        };
      });
    },
    setAdmin: (memberId: string, isAdmin: boolean) => setDb((d) => ({ ...d, members: d.members.map((m) => m.id === memberId ? { ...m, isAdmin } : m) })),
    drafts,
    setDraft: (meetingId: string, draft: MeetingDraft | null) => {
      setDrafts((prev) => {
        const next = { ...prev };
        if (draft) next[meetingId] = draft; else delete next[meetingId];
        return next;
      });
    },
    openMeeting: (openerId: string, force = false) => {
      const existing = db.meetings.find((m) => m.status === 'OPEN');
      if (existing && !force) throw new Error('OPEN_EXISTS');
      const flippedC = db.commitments.filter((c) => c.status === 'UNMARKED').map((c) => c.id);
      const flippedS = db.consequences.filter((s) => s.status === 'UNMARKED').map((s) => s.id);
      const id = uid('meet');
      const meetings = existing && force
        ? db.meetings.map((m) => m.status === 'OPEN' ? { ...m, status: 'FORCE_DISCARDED' as const, closedAt: new Date().toISOString() } : m)
        : db.meetings;
      const reverted = existing && force
        ? {
            commitments: db.commitments.map((c) => (db.meetings.find((m) => m.id === existing.id)?.flippedCommitmentIds.includes(c.id) ? { ...c, status: 'UNMARKED' as Status } : c)),
            consequences: db.consequences.map((s) => (db.meetings.find((m) => m.id === existing.id)?.flippedConsequenceIds.includes(s.id) ? { ...s, status: 'UNMARKED' as Status } : s)),
          }
        : { commitments: db.commitments, consequences: db.consequences };
      // Apply flip for the new meeting
      const flippedSetC = new Set(flippedC);
      const flippedSetS = new Set(flippedS);
      const next: Db = {
        ...db,
        meetings: [...meetings, { id, openerId, status: 'OPEN', openedAt: new Date().toISOString(), closedAt: null, flippedCommitmentIds: flippedC, flippedConsequenceIds: flippedS }],
        commitments: reverted.commitments.map((c) => flippedSetC.has(c.id) ? { ...c, status: 'NOT_DONE' as Status } : c),
        consequences: reverted.consequences.map((s) => flippedSetS.has(s.id) ? { ...s, status: 'NOT_DONE' as Status } : s),
      };
      setDb(next);
      return next.meetings[next.meetings.length - 1];
    },
    finishMeeting: (meetingId: string, draft: MeetingDraft) => {
      setDb((d) => {
        const meeting = d.meetings.find((m) => m.id === meetingId);
        if (!meeting || meeting.status !== 'OPEN') throw new Error('MEETING_GONE');
        const now = new Date().toISOString();
        let commitments = d.commitments;
        let consequences = d.consequences;
        // DONE-instead
        const doneIds = Object.entries(draft.resolutions).filter(([, r]) => r.type === 'DONE').map(([k]) => k);
        commitments = commitments.map((c) => doneIds.includes(c.id) ? { ...c, status: 'DONE' as Status } : c);
        consequences = consequences.map((s) => doneIds.includes(s.id) ? { ...s, status: 'DONE' as Status } : s);
        // Freeze snapshot (original items become committed)
        const snapIds = new Set([...draft.snapshotCommitmentIds, ...draft.snapshotConsequenceIds]);
        commitments = commitments.map((c) => snapIds.has(c.id) ? { ...c, committed: true } : c);
        consequences = consequences.map((s) => snapIds.has(s.id) ? { ...s, committed: true } : s);
        // New consequences + commitments (born uncommitted)
        const newSqIds: string[] = [];
        for (const dc of [...draft.draftConsequences, ...draft.standaloneConsequences]) {
          const sq: Consequence = { id: uid('sq'), memberId: dc.memberId, consequenceText: dc.consequenceText, causeText: dc.causeText, status: 'UNMARKED', parentCommitmentId: dc.parentCommitmentId, parentConsequenceId: dc.parentConsequenceId, createdBy: draft.openerId, createdAt: now, meetingId, committed: false };
          newSqIds.push(sq.id);
          consequences = [...consequences, sq];
        }
        const newCIds: string[] = [];
        for (const [memberId, texts] of Object.entries(draft.newCommitments)) {
          for (const text of texts) {
            if (!text.trim()) continue;
            const c: Commitment = { id: uid('c'), memberId, text: text.trim(), status: 'UNMARKED', createdBy: draft.openerId, createdAt: now, meetingId, committed: false };
            newCIds.push(c.id);
            commitments = [...commitments, c];
          }
        }
        const feedMsg: FeedMessage = { id: uid('f'), authorId: draft.openerId, kind: 'MEETING', meetingId, createdAt: now, commitmentIds: newCIds, consequenceIds: newSqIds };
        const feed = [...d.feed, feedMsg];
        const meetings = d.meetings.map((m) => m.id === meetingId ? { ...m, status: 'FINISHED' as const, closedAt: now } : m);
        return { ...d, commitments, consequences, feed, meetings };
      });
      setDrafts((prev) => { const next = { ...prev }; delete next[meetingId]; return next; });
    },
    undoMeeting: (meetingId: string) => {
      setDb((d) => {
        const m = d.meetings.find((x) => x.id === meetingId);
        if (!m || m.status !== 'OPEN') return d;
        const now = new Date().toISOString();
        const cIds = new Set(m.flippedCommitmentIds);
        const sIds = new Set(m.flippedConsequenceIds);
        return {
          ...d,
          commitments: d.commitments.map((c) => cIds.has(c.id) ? { ...c, status: 'UNMARKED' as Status } : c),
          consequences: d.consequences.map((s) => sIds.has(s.id) ? { ...s, status: 'UNMARKED' as Status } : s),
          meetings: d.meetings.map((x) => x.id === meetingId ? { ...x, status: 'UNDONE' as const, closedAt: now } : x),
        };
      });
      setDrafts((prev) => { const next = { ...prev }; delete next[meetingId]; return next; });
    },
    getMeeting: (id: string) => db.meetings.find((m) => m.id === id),
    openMeetingRow,
  }), [db, me, roleOf, holderOf, drafts, openMeetingRow]);

  return <AppCtx.Provider value={ctxValue}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const v = useContext(AppCtx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}
