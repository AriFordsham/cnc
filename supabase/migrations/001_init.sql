-- Commitments & Consequences — v2 schema for Supabase
-- Apply in: Supabase Dashboard > SQL Editor (or `supabase db push` if using CLI).

create extension if not exists pgcrypto;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade not null,
  email text unique not null,
  display_name text not null,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text unique not null,
  created_by uuid references public.members(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('Scribe','Schmuck','Leader')),
  member_id uuid not null references public.members(id) on delete cascade,
  assigned_by uuid references public.members(id),
  assigned_at timestamptz not null default now()
);
create unique index role_assignments_one_per_role on public.role_assignments(role);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  opener_id uuid not null references public.members(id),
  status text not null check (status in ('OPEN','FINISHED','UNDONE','FORCE_DISCARDED')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  flipped_commitment_ids uuid[] not null default '{}',
  flipped_consequence_ids uuid[] not null default '{}'
);
create unique index meetings_one_open on public.meetings((status)) where status = 'OPEN';

create table public.commitments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  text text not null,
  status text not null default 'UNMARKED' check (status in ('UNMARKED','DONE','NOT_DONE')),
  created_by uuid not null references public.members(id),
  created_at timestamptz not null default now(),
  meeting_id uuid references public.meetings(id),
  committed boolean not null default false
);

create table public.consequences (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  consequence_text text not null,
  cause_text text,
  status text not null default 'UNMARKED' check (status in ('UNMARKED','DONE','NOT_DONE')),
  parent_commitment_id uuid references public.commitments(id) on delete restrict,
  parent_consequence_id uuid references public.consequences(id) on delete restrict,
  created_by uuid not null references public.members(id),
  created_at timestamptz not null default now(),
  meeting_id uuid references public.meetings(id),
  committed boolean not null default false,
  check (
    (parent_commitment_id is not null or parent_consequence_id is not null) and cause_text is null
    or
    (parent_commitment_id is null and parent_consequence_id is null) and (cause_text is not null and cause_text <> '')
  ),
  check (not (parent_commitment_id is not null and parent_consequence_id is not null))
);

create table public.feed_messages (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.members(id),
  kind text not null check (kind in ('COMMITMENT','CONSEQUENCE','MEETING')),
  meeting_id uuid references public.meetings(id),
  created_at timestamptz not null default now()
);

create table public.feed_message_items (
  id uuid primary key default gen_random_uuid(),
  feed_message_id uuid not null references public.feed_messages(id) on delete cascade,
  commitment_id uuid references public.commitments(id) on delete cascade,
  consequence_id uuid references public.consequences(id) on delete cascade,
  position int not null default 0,
  check (commitment_id is not null or consequence_id is not null)
);
create index feed_items_msg on public.feed_message_items(feed_message_id, position);

-- RLS: authenticated members can read everything; writes go via Edge Function / SECURITY DEFINER RPCs (defense-in-depth).
alter table public.members enable row level security;
alter table public.invite_codes enable row level security;
alter table public.role_assignments enable row level security;
alter table public.meetings enable row level security;
alter table public.commitments enable row level security;
alter table public.consequences enable row level security;
alter table public.feed_messages enable row level security;
alter table public.feed_message_items enable row level security;

create policy "members read all" on public.members for select using (auth.role() = 'authenticated');
create policy "codes no client read" on public.invite_codes for select using (false); -- Edge Function reads via service role
create policy "roles read all" on public.role_assignments for select using (auth.role() = 'authenticated');
create policy "meetings read all" on public.meetings for select using (auth.role() = 'authenticated');
create policy "commitments read all" on public.commitments for select using (auth.role() = 'authenticated');
create policy "consequences read all" on public.consequences for select using (auth.role() = 'authenticated');
create policy "feed read all" on public.feed_messages for select using (auth.role() = 'authenticated');
create policy "feed items read all" on public.feed_message_items for select using (auth.role() = 'authenticated');
-- All INSERT/UPDATE/DELETE: none for anon/authenticated directly (service role bypasses RLS in Edge Function).
-- Owner self-marking DONE/NOT_DONE/UNMARKED can be added as policies if you prefer client writes; kept server-side by design.

-- Helpers for Edge Function
create or replace function public.is_role(p_member uuid, p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.role_assignments where member_id = p_member and role = p_role);
$$;
