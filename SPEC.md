# Commitments & Consequences — v2

> Consolidated from v1 (SPEC.md) + Q&A R1–R22 + follow-ups (Dec 2026). This is the buildable spec. All Q&A resolved.
> Items marked **Judgement** are decisions made where R17 deferred to implementer, or where an edge was underspecified. Override any of them before build.

## 0. Product in one sentence

A closed group (invited via Google OAuth) tracks who committed to what, marks it done or not, and runs a single-at-a-time Meeting (opened by the Scribe or Schmuck) that consequences every missed (NOT_DONE) item and publishes a record to the Feed.

## 1. Hosting & stack

- **Frontend:** React + TypeScript (Vite SPA), hosted on GitHub Pages. Supabase JS client. Routing: client-side (react-router or equivalent — judgement).
- **Backend:** Supabase (Postgres + Auth + Storage not needed + Edge Functions for server-only ops: invite-code validation, role reassignment, meeting commit/undo transaction, force-discard). RLS on.
- **Non-goals (confirmed R28):** deadlines/due dates, email notifications, comments, public pages, mobile apps, attachments.

## 2. Auth & membership

- Auth provider: **Google OAuth only** (Supabase Auth). No email/password.
- Read visibility: **authenticated members only** (R7). No anonymous/public read. RLS denies anon key on all tables except auth.
- Member row is created **after successful Google Auth** on first login (R1):
  1. New Google user lands on app → prompted for invite code (or code comes via URL param `/join?code=XXXX` — judgement, improves UX).
  2. Edge Function validates code server-side: exists, `expires_at > now()` (48h). Multiple-use, concurrent codes allowed, no revoke (R21).
  3. On success, `members` row inserted (`auth_user_id`, `email`, `display_name` from Google profile, `created_at`). Code is *not* consumed (multiple-use).
  4. Subsequent logins: auth user → member row found → straight in, no code.
- **Invite codes:** Generated in-app by Admin (R1). In-app copy-to-clipboard, plaintext shown once. Stored as hash (e.g. SHA-256) + `created_by`, `created_at`, `expires_at = created_at + 48h`. No expiry extension, no revocation. Admin can generate unlimited concurrent codes.
- **First Admin:** manual SQL insert `members` + `admin` flag (R2). All subsequent Admins appointed by an Admin (in-app).
- Code entropy/length: judgement — 10 chars from Crockford Base32 (~50 bits), display grouped `XXXX-XXXX-XX`. Short enough to copy, long enough to not guess, rate-limited on Edge Function.

## 3. Roles (single-person holders, may overlap)

| Role | Holder | Granted by | Meaning |
|---|---|---|---|
| `Admin` | 0..n | Admin (or manual seed) | Full CRUD on everything |
| `Scribe` | 0..1 | Admin or Leader | Assign commitments/consequences to anyone; open Meeting (full flow); mark others DONE/NOT_DONE; edit/delete C/C |
| `Schmuck` | 0..1 | Admin or Leader | Assign consequences to anyone **except self**; open Meeting (consequences only) |
| `Leader` | 0..1 | Admin or Leader | Regular member powers + reassign Scribe/Schmuck/Leader (including self). No meeting opening, no special C/C powers (R2) |

- Roles may overlap — one person can hold e.g. Scribe+Schmuck (R4). Permissions are the union.
- Reassignment is a straight **replace** (R3). Current holder loses role instantly. Can Leader self-appoint to Scribe/Schmuck? Yes. Can Leader transfer Leader? Yes, and Admin can too (R3).
- `Leader` powers = exactly: regular member self-powers + role reassignment. No opening meetings, no assigning commitments/consequences to others, no marking others (R2).
- Roles are *not* stored as multiple flags on `members`; they are rows in a `role_assignments` table with partial unique index (one holder per type). Admin is a boolean on the member (multiple admins allowed) — **Judgement D1**.

### Permission matrix (write)

| Action | Member (self) | Scribe | Schmuck | Leader | Admin |
|---|---|---|---|---|---|
| Create commitment for self | ✅ | ✅ | ✅ | ✅ | ✅ |
| Create commitment for other | ❌ | ✅ | ❌ | ❌ | ✅ |
| Create consequence for self | ❌ (R6, Q12 auto-owner) | ✅ | ❌ | ❌ | ✅ |
| Create consequence for other | ❌ | ✅ | ✅ | ❌ | ✅ |
| Create consequence for Schmuck | ❌ | ✅ | — | ✅ | ✅ |
| Mark own DONE/NOT_DONE | ✅ | ✅ | ✅ | ✅ | ✅ |
| Mark others DONE/NOT_DONE | ❌ | ✅ | ❌ * | ❌ | ✅ |

\* Except inside own Meeting: Schmuck opener **can** mark others DONE (DONE-instead, §7.2)
| Reset own to UNMARKED (pre-commit) | ✅ (R13) | ✅ | ✅ | ✅ | ✅ |
| Reset others to UNMARKED (pre-commit) | ❌ | ✅ | ❌ | ❌ | ✅ |
| Edit commitment text | ❌ (R6, never, even UNMARKED) | ✅ | ❌ | ❌ | ✅ |
| Delete commitment/consequence | ❌ | ✅ | ❌ | ❌ | ✅ |
| Open Meeting | ❌ | ✅ | ✅ (consequences only) | ❌ | ❌* |
| Reassign Scribe/Schmuck/Leader | ❌ | ❌ | ❌ | ✅ | ✅ |
| Appoint/revoke Admin | ❌ | ❌ | ❌ | ❌ | ✅ |
| Generate invite code | ❌ | ❌ | ❌ | ❌ | ✅ |
| Force-discard other's Meeting | — | ✅ (any Scribe/Schmuck, R18) | ✅ (any Scribe/Schmuck, R18) | ❌ | ❌ |

\* `Admin` has full CRUD but is *not* a meeting opener (single-viewer + R16). Admin can be made Scribe/Schmuck to open. **Judgement D2.**

## 4. Data model

### 4.1 `members`
`id uuid pk`, `auth_user_id uuid unique (fk auth.users)`, `email text unique`, `display_name text`, `is_admin boolean default false`, `created_at timestamptz`.

### 4.2 `invite_codes`
`id uuid pk`, `code_hash text unique`, `created_by uuid fk members`, `created_at`, `expires_at`. Multiple-use: no `used` flag. Valid = `expires_at > now()`.

### 4.3 `role_assignments`
`id uuid pk`, `role text check (Scribe,Schmuck,Leader)`, `member_id uuid fk members`, `assigned_by uuid fk members`, `assigned_at`. Partial unique index: one active row per `role`.

### 4.4 `commitments`
`id uuid pk`, `member_id uuid fk (assignee)`, `text text`, `status text check (UNMARKED,DONE,NOT_DONE) default UNMARKED`, `created_by uuid fk members`, `created_at`, `meeting_id uuid nullable (fk meetings, if created in a meeting)`, `committed boolean default false` (frozen for reset — see §7).

### 4.5 `consequences`
`id uuid pk`, `member_id uuid fk (assignee)`, `consequence_text text`, `cause_text text nullable`, `status text check (UNMARKED,DONE,NOT_DONE) default UNMARKED`, `parent_type text check (COMMITMENT, CONSEQUENCE) nullable`, `parent_id uuid nullable` (polymorphic — judgement: two nullable FKs `parent_commitment_id`/`parent_consequence_id` preferred over polymorphic for FK integrity; UI treats as one link), `created_by uuid fk`, `created_at`, `meeting_id uuid nullable`, `committed boolean default false`.

**Disjoint union (R13), enforced by CHECK:**
- Linked: `parent_id IS NOT NULL AND cause_text IS NULL` — `consequence_text` = what the consequence *is*.
- Standalone: `parent_id IS NULL AND cause_text IS NOT NULL (non-empty)` — `consequence_text` + `cause_text`.
No other combinations allowed.

Assignee rule:
- Linked: `member_id` = owner of the parent item (R12). Server enforces this (trigger/Edge Function), client cannot choose.
- Standalone: `member_id` = free choice (R12), excluding self if creator is Schmuck (R6).

### 4.6 `meetings`
`id uuid pk`, `opener_id uuid fk`, `status text check (OPEN,FINISHED,UNDONE,FORCE_DISCARDED)`, `opened_at`, `closed_at`, `flipped_ids uuid[]` (commitment/consequence ids that were UNMARKED at open and flipped to NOT_DONE — needed for Undo/force-discard). Partial unique index: only one `OPEN` row at a time.

Drafts are **not** in the DB (R19). Draft = localStorage, key `meeting-draft:{meetingId or openerId?}`. Judgement: keyed by `meetingId` (server-generated at open), so a fresh attempt never resurrects an orphan draft.

### 4.7 Feed

Two-table model:
- `feed_messages`: `id uuid pk`, `created_at`, `author_id uuid fk`, `kind check (COMMITMENT,CONSEQUENCE,MEETING)`, `meeting_id nullable`.
  - Single/commitment/consequence outside meeting: one row per item (R22).
  - Meeting: **one** row for the whole meeting (R14, R22), author = opener (Scribe or Schmuck, R22).
- `feed_message_items`: `feed_message_id fk`, `commitment_id nullable`, `consequence_id nullable`, `position int`.
  - Single messages: exactly one item. Meeting message: one item per created consequence + per created commitment. DONE-instead resolutions **excluded** (R14).
- Feed badge: **derived live** from `commitments.status`/`consequences.status` via join, never snapshotted (R20). `UNMARKED` → no badge. `DONE` → 👍, `NOT_DONE` → 👎.

## 5. Status lifecycle

`UNMARKED → DONE / NOT_DONE` disjoint (R8). `DONE`/`NOT_DONE` are *parallel* terminal-ish states, not a progression. Transitions:

- Owner can set own `UNMARKED ↔ DONE / NOT_DONE` freely **until** the item is `committed` (a finished meeting has included it — see §7). After commit: frozen, **except** via meeting resolution (consequence link, or Scribe DONE-instead) which itself is a committed change.
- Reset to `UNMARKED` clears the feed badge (badge always reflects current state, R20).
- New items always start `UNMARKED`.
- Meeting open flips **all** `UNMARKED` items (commitments + consequences, all members) → `NOT_DONE`, recording `flipped_ids`. This is the *only* mass transition. The flip is **provisional only**: it is *committed* (items frozen via `committed=true`) only at Meeting Finish. If Undo/force-discard, it is reverted and never committed.
- Un-done for meeting purposes = `NOT_DONE` (R8). `UNMARKED` items cannot be UNMARKED *after* their meeting opens — they were flipped; before that they exist as `UNMARKED` between meetings, awaiting the next open.

## 6. Chain rule (R7, R8, R15)

- A consequence's chain = linked ancestry following parent pointers (consequence → consequence → … → root). Root may be a **Commitment** (does not count) or a **Standalone Consequence** (counts as 1).
- `chain_length(X)` = **number of consequences** in the ancestry including X, plus 1 if the root is a standalone consequence. I.e. standalone consequences count in the chain rule (follow-up): a standalone itself is 1, and anything linked onto it is +1 on top.
  - `C1` missed → `A` created → `A.chain_length = 1` → **not displayed**.
  - `A` missed → `B` created, parent = A → `B.chain_length = 2` → displayed **"2nd time missed"** (R8).
  - `B` missed → `C` → displayed **"3rd time missed"**.
  - Standalone `S` created (cause text) → `S.chain_length = 1` → not displayed. `S` missed → `T` linked to S → `T.chain_length = 2` → displayed **"2nd time missed"** (standalone counted).
- **Display rule:** Show chain only on **consequences**, only when `chain_length > 1`, as `"Nth time missed"` (ordinal suffix) or `"Chain of N"` — pick one in UI copy; spec defines N only.
- Computed live from parent pointers (or materialised on writes and recomputed on re-parent — either; recompute-on-read is simplest).
- Chain items are always `NOT_DONE` at the moment of linking (you can only link to a NOT_DONE parent, R15), but their current status may later change to DONE. Chain counts *structure*, not current status.

## 7. Meeting flow (the core transaction)

### 7.1 Open
- Actor: Scribe (full) or Schmuck (consequences-only, R6). Only one `OPEN` meeting globally, single viewer (opener only, R16 — even Admin cannot view).
- Server transaction (Edge Function / RPC):
  1. Assert no `OPEN` meeting. If one exists → return 409 with `{opener_name, opened_at}`. Client warns (R9). If the attempter is a Scribe/Schmuck they may choose **Force discard & open** (R9/R18): existing meeting → `FORCE_DISCARDED`, revert its `flipped_ids` to `UNMARKED`, then proceed with fresh open. Original opener's draft is dropped on next access (R18).
  2. Insert `meetings` row OPEN.
  3. `UPDATE commitments+consequences SET status='NOT_DONE' WHERE status='UNMARKED'`, capturing ids into `flipped_ids`.
- Client initialises localStorage draft with the post-open snapshot: all `NOT_DONE` items separated into Commitments list and Consequences list, each row = assignee, text, chain badge.

### 7.2 Screen 1 — Consequences (Scribe and Schmuck)
For **each** `NOT_DONE` commitment and **each** `NOT_DONE` consequence exactly one resolution is required (R16):
- **(a)** Create exactly one linked consequence: free-text consequence description, assignee auto = missed item's owner (R12), parent = the missed item.
- **(b)** Mark the missed item `DONE` instead. Available to **both Scribe and Schmuck** when they are the meeting opener (follow-up). Outside a meeting Schmuck still cannot mark others.
- Plus a standalone block at the bottom: consequence text + cause text, free-choice assignee, repeatable N times.
- "Skip" is not a third option — (a) or (b) must cover every item before Finish is enabled. Progress counter: `3 of 7 resolved`.
- **Go back** (R20) means screen navigation is free: the Scribe can return to Screen 1 from Screen 2 any time before Finish, drafts preserved.

### 7.3 Screen 2 — New Commitments (Scribe only)
- Per-member N free-text inputs (R21). Scribe is a normal member — included in the member list (R21). Skipping a member = no commitment for them.
- New commitments are `UNMARKED` in the draft.

### 7.4 Finish (commit)
- Atomic server transaction (Edge Function, R19): nothing has touched the DB except the opening flip and the meeting lock row.
  1. Insert all draft consequences (with parent links), all draft commitments.
  2. Apply DONE-instead status changes to originals.
  3. Mark all original snapshot items `committed = true` (including flipped and DONE-instead). This is the reset freeze (R13/R19) — and the only point at which the opening flip is committed. New draft items start uncommitted (see D6).
  4. Insert single grouped `feed_messages` row (MEETING) + items (R14: DONE-instead not listed).
  5. `meetings` → `FINISHED`, clear lock, client clears localStorage draft.
- Schmuck Finish: same, minus commitments, but including DONE-instead. Publishes same-shaped meeting message with Schmuck as author, items = consequences only (R22).

### 7.5 Undo / Force-discard
- **Undo (opener only, until Finished):** Discards meeting (R10). Server: revert `flipped_ids` → `UNMARKED`, meeting → `UNDONE`, clear lock. Client: delete draft. No consequence/commitment rows ever existed, so nothing else to roll back (R19).
- **Force-discard (any Scribe/Schmuck opening while one is OPEN):** Same server effect as Undo (revert flip + lock clear + `FORCE_DISCARDED`), but for another person's meeting. Original opener's next Finish/Undo attempt fails with "meeting no longer exists" → client drops draft (R18). **Judgement D3:** this is the *only* abandon path (R11: no separate Abandon).

## 8. Views

### 8.1 Home (own view)
- Home shows **all uncommitted C/C** for the current member (follow-up): own commitments + consequences where `committed = false`, regardless of status (`UNMARKED` and `NOT_DONE`). Committed items disappear from Home (they remain in Feed). Split into two sections: "Missed (NOT_DONE)" and "Open (UNMARKED)", oldest first (R23).
- Actions: mark DONE / NOT_DONE (badge updates immediately), reset to UNMARKED (if not committed), create self-commitment (inline form, R23).
- Each row: text, status badge, chain ordinal if consequence with N>1.

### 8.2 Feed
- Ascending order, WhatsApp-*like* layout (grouped bubbles by author, generous spacing — **not** a clone, R24).
- Load: **newest at bottom**, scroll-up paginates in batches (judgement: 50/batch, cursor on `created_at+id`, keep scroll anchor stable so content doesn't jump).
- Rows: commitment text / consequence text (+ cause for standalone, + "2nd time missed" if chain >1), assignee, author, timestamp, live status badge 👍/👎. Meeting message: expandable group — header "Meeting — {opener} — {date}", then list of items; tapping an item jumps to the original entry (badge live).
- Filters: none in v1 (judgement — add later if needed).

### 8.3 Meeting (opener only)
- Strictly visible to the opener (R25). Other members see nothing (not even "meeting in progress").
- Steps: (1) Consequences → (2) Commitments (Scribe only) → Finish/Undo. Progress indicator, back navigation, draft autosaved to localStorage on every keystroke (R19).

### 8.4 Admin (extra, minimal)
- Member list, invite-code generator (shows code + expiry + copy), role assignment dropdowns (Scribe/Schmuck/Leader), promote/demote Admin, force-discard button (maybe not needed — force happens on next open attempt; judgement).

## 9. Judgement calls (documented, override freely)

- **D1.** Admin = boolean on `members` (multiple allowed). Leader/Schmuck/Scribe = rows in `role_assignments` with one-per-type unique index. Rationale: Admin is a membership property; the three are offices.
- **D2.** Admin cannot open a Meeting directly (aligns with R16 single-viewer + R17). Needs Scribe/Schmuck too.
- **D3.** Force-discard = Undo-without-permission. Its original flip is fully reverted; original opener is *not* notified (no notification infra — non-goal). They discover it on their next Finish attempt, which fails cleanly and drops the draft.
- **D5. Delete re-parenting (R17):** Deleting a consequence that has children: children re-link to the deleted node's parent (which may be a commitment or a standalone consequence — chain recomputes per §6, standalone roots count; may drop to 1/hidden). Deleting a **commitment** that still has linked consequences: **blocked** ("Delete its consequences first") — alternative would be orphan/standalone with no cause text, which violates the disjoint union. Commitments with no consequences: deletable freely (Scribe/Admin only).
- **D6. `committed` freeze:** Set on Finish for every item in the meeting snapshot (flipped + DONE-instead + already-NOT_DONE) — that Finish is the only commitment of the opening flip. Items created *anywhere* (outside a meeting or during one) start **uncommitted** (`committed=false`) and appear on Home; they become committed at the next finished meeting that snapshots them. Meaning of R13 "unless a meeting has been committed" = `committed = false`.
- **D7. Reset by opener (R20):** Reset-to-UNMARKED permitted for the owner and for Scribe/Admin. Schmuck may reset *only* items he is currently resolving in his own meeting draft (draft-local; nothing in DB until Finish). Feed badge clears to no-badge on reset.
- **D8. Code via URL param (`/join?code=`)** in addition to manual entry — judgement, avoids transcription errors.

## 10. Build order (proposal)

1. Supabase schema + RLS (members, codes, roles, C/C, meetings, feed) + Edge Functions: invite-code create/validate, open-meeting transaction, finish-meeting transaction, undo/force-discard.
2. Auth + join flow + member provisioning.
3. Home + Feed (read-only first).
4. Meeting screens (draft in localStorage → Finish commit).
5. Admin screens (codes, roles).
6. Polish: chain ordinals, badges, scroll-up pagination, WhatsApp-like feed styling.

All Q&A resolved (standalone-in-chain, Schmuck DONE-instead, flip committed only at Finish, Home = all uncommitted). Ready to build on sign-off.
