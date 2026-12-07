// Meeting / invite / role transactions — service role. Deploy: `supabase functions deploy meeting`
// Single endpoint dispatching by { action }.
//
// Actions:
//  - generate-code  (Admin)               -> { code } plaintext once
//  - validate-code  (auth user)            -> provisions member on first login
//  - open           (Scribe/Schmuck)       -> creates OPEN meeting + flips UNMARKED->NOT_DONE
//  - finish         (opener)               -> atomic commit of draft {consequences,newCommitments,doneInsteadIds,snapshotIds}
//  - undo           (opener)               -> revert flip, close
//  - force-discard  (Scribe/Schmuck)       -> revert other's flip, close, open own
//  - assign-role    (Admin/Leader)         -> replace Scribe/Schmuck/Leader
//  - set-admin      (Admin)                -> flip members.is_admin
//
// NOTE: This is a functional reference implementation. Review RLS/service-key handling
// before production use. The demo frontend (no Supabase env) implements the same logic
// in src/store/AppContext.tsx and persists to localStorage.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const { action, ...payload } = await req.json();
    // Auth: caller must be a Supabase Auth user (Edge Function verifies JWT if SUPABASE_JWT_SECRET set)
    const jwt = req.headers.get('Authorization')?.replace('Bearer ', '');
    if (!jwt) return json({ error: 'missing jwt' }, 401);
    const { data: { user } } = await supabase.auth.getUser(jwt);
    if (!user) return json({ error: 'bad jwt' }, 401);
    const { data: member } = await supabase.from('members').select('*').eq('auth_user_id', user.id).maybeSingle();

    if (action === 'generate-code') {
      if (!member?.is_admin) return json({ error: 'admin only' }, 403);
      const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      const code = Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
      const { error } = await supabase.from('invite_codes').insert({ code_hash: await sha256(code), created_by: member.id, expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString() });
      if (error) return json({ error: error.message }, 500);
      return json({ code, expiresInHours: 48 });
    }

    if (action === 'validate-code') {
      if (member) return json({ ok: true, alreadyMember: true });
      const hash = await sha256(String(payload.code).trim().toUpperCase().replace(/-/g, ''));
      const { data: rec } = await supabase.from('invite_codes').select('*').eq('code_hash', hash).gt('expires_at', new Date().toISOString()).maybeSingle();
      if (!rec) return json({ error: 'invalid or expired code' }, 403);
      const displayName = user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'Member';
      const { error } = await supabase.from('members').insert({ auth_user_id: user.id, email: user.email!, display_name: displayName });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    // All remaining actions need a member
    if (!member) return json({ error: 'not a member' }, 403);

    if (action === 'open' || action === 'force-discard') {
      const roleCheck = await supabase.from('role_assignments').select('role').eq('member_id', member.id).in('role', ['Scribe', 'Schmuck']);
      if (!roleCheck.data?.length && !member.is_admin) return json({ error: 'scribe/schmuck only' }, 403);
      const { data: open } = await supabase.from('meetings').select('*').eq('status', 'OPEN').maybeSingle();
      if (open) {
        if (action !== 'force-discard') return json({ error: 'meeting open', openerId: open.opener_id, openedAt: open.opened_at }, 409);
        // revert previous flip
        if (open.flipped_commitment_ids?.length) await supabase.from('commitments').update({ status: 'UNMARKED' }).in('id', open.flipped_commitment_ids);
        if (open.flipped_consequence_ids?.length) await supabase.from('consequences').update({ status: 'UNMARKED' }).in('id', open.flipped_consequence_ids);
        await supabase.from('meetings').update({ status: 'FORCE_DISCARDED', closed_at: new Date().toISOString() }).eq('id', open.id);
      }
      const { data: flippedC } = await supabase.from('commitments').select('id').eq('status', 'UNMARKED');
      const { data: flippedS } = await supabase.from('consequences').select('id').eq('status', 'UNMARKED');
      await supabase.from('commitments').update({ status: 'NOT_DONE' }).eq('status', 'UNMARKED');
      await supabase.from('consequences').update({ status: 'NOT_DONE' }).eq('status', 'UNMARKED');
      const { data: meeting, error } = await supabase.from('meetings').insert({ opener_id: member.id, status: 'OPEN', flipped_commitment_ids: (flippedC ?? []).map((c: any) => c.id), flipped_consequence_ids: (flippedS ?? []).map((c: any) => c.id) }).select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ meeting });
    }

    if (action === 'finish') {
      const { meetingId, draft } = payload as any;
      const { data: meeting } = await supabase.from('meetings').select('*').eq('id', meetingId).single();
      if (!meeting || meeting.status !== 'OPEN' || meeting.opener_id !== member.id) return json({ error: 'meeting gone' }, 410);
      // NOTE: production should wrap the below in an RPC transaction. Service-role multi-write shown for clarity.
      const now = new Date().toISOString();
      const doneIds: string[] = draft.doneInsteadIds ?? [];
      if (doneIds.length) {
        await supabase.from('commitments').update({ status: 'DONE' }).in('id', doneIds);
        await supabase.from('consequences').update({ status: 'DONE' }).in('id', doneIds);
      }
      const snap: string[] = draft.snapshotIds ?? [];
      if (snap.length) {
        await supabase.from('commitments').update({ committed: true }).in('id', snap);
        await supabase.from('consequences').update({ committed: true }).in('id', snap);
      }
      const consIds: string[] = [], comIds: string[] = [];
      for (const dc of draft.consequences ?? []) {
        const { data: sq, error } = await supabase.from('consequences').insert({ member_id: dc.memberId, consequence_text: dc.consequenceText, cause_text: dc.causeText ?? null, parent_commitment_id: dc.parentCommitmentId ?? null, parent_consequence_id: dc.parentConsequenceId ?? null, created_by: member.id, meeting_id: meetingId }).select().single();
        if (error) return json({ error: error.message }, 500);
        consIds.push(sq.id);
      }
      for (const [memberId, texts] of Object.entries(draft.newCommitments ?? {}) as [string, string[]][]) {
        for (const text of texts) {
          if (!text.trim()) continue;
          const { data: c, error } = await supabase.from('commitments').insert({ member_id: memberId, text: text.trim(), created_by: member.id, meeting_id: meetingId }).select().single();
          if (error) return json({ error: error.message }, 500);
          comIds.push(c.id);
        }
      }
      const { data: msg } = await supabase.from('feed_messages').insert({ author_id: member.id, kind: 'MEETING', meeting_id: meetingId }).select().single();
      const items = [...consIds.map((id, i) => ({ feed_message_id: msg.id, consequence_id: id, position: i })), ...comIds.map((id, i) => ({ feed_message_id: msg.id, commitment_id: id, position: consIds.length + i }))];
      if (items.length) await supabase.from('feed_message_items').insert(items);
      await supabase.from('meetings').update({ status: 'FINISHED', closed_at: now }).eq('id', meetingId);
      return json({ ok: true });
    }

    if (action === 'undo') {
      const { meetingId } = payload as any;
      const { data: meeting } = await supabase.from('meetings').select('*').eq('id', meetingId).single();
      if (!meeting || meeting.status !== 'OPEN' || meeting.opener_id !== member.id) return json({ error: 'meeting gone' }, 410);
      if (meeting.flipped_commitment_ids?.length) await supabase.from('commitments').update({ status: 'UNMARKED' }).in('id', meeting.flipped_commitment_ids);
      if (meeting.flipped_consequence_ids?.length) await supabase.from('consequences').update({ status: 'UNMARKED' }).in('id', meeting.flipped_consequence_ids);
      await supabase.from('meetings').update({ status: 'UNDONE', closed_at: new Date().toISOString() }).eq('id', meetingId);
      return json({ ok: true });
    }

    if (action === 'assign-role') {
      const { role, memberId } = payload as any;
      const { data: am } = await supabase.from('role_assignments').select('role').eq('member_id', member.id);
      const isLeader = am?.some((r: any) => r.role === 'Leader');
      if (!member.is_admin && !isLeader) return json({ error: 'admin/leader only' }, 403);
      await supabase.from('role_assignments').delete().eq('role', role);
      if (memberId) await supabase.from('role_assignments').insert({ role, member_id: memberId, assigned_by: member.id });
      return json({ ok: true });
    }

    if (action === 'set-admin') {
      if (!member.is_admin) return json({ error: 'admin only' }, 403);
      const { error } = await supabase.from('members').update({ is_admin: payload.isAdmin }).eq('id', payload.memberId);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
