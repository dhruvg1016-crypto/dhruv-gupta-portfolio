-- Dhruv Portfolio Collaboration: initial database schema
-- Run this in Supabase SQL Editor after reviewing it.
-- This schema is a foundation only. Do not enable guest access until the
-- invitation-validation server functions and RLS policies have been deployed.

create extension if not exists pgcrypto;

create table if not exists public.collab_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.collab_members (
  room_id uuid not null references public.collab_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','editor','viewer')),
  joined_at timestamptz not null default now(),
  primary key (room_id,user_id)
);

create table if not exists public.collab_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.collab_rooms(id) on delete cascade,
  token_hash text not null unique,
  role text not null check (role in ('editor','viewer')),
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.collab_files (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.collab_rooms(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.collab_notes (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.collab_rooms(id) on delete cascade,
  body text not null default '',
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

create index if not exists collab_members_user_idx on public.collab_members(user_id);
create index if not exists collab_invites_room_idx on public.collab_invites(room_id);
create index if not exists collab_files_room_idx on public.collab_files(room_id);

alter table public.collab_rooms enable row level security;
alter table public.collab_members enable row level security;
alter table public.collab_invites enable row level security;
alter table public.collab_files enable row level security;
alter table public.collab_notes enable row level security;

-- Membership is readable only by members of that room.
create policy "Members can read their room membership"
on public.collab_members for select to authenticated
using (user_id = auth.uid() or exists (
  select 1 from public.collab_members mine
  where mine.room_id = collab_members.room_id and mine.user_id = auth.uid()
));

create policy "Members can read their rooms"
on public.collab_rooms for select to authenticated
using (exists (select 1 from public.collab_members m
  where m.room_id = collab_rooms.id and m.user_id = auth.uid()));

create policy "Editors and owners can add room files"
on public.collab_files for insert to authenticated
with check (uploaded_by = auth.uid() and exists (
  select 1 from public.collab_members m
  where m.room_id = collab_files.room_id and m.user_id = auth.uid()
  and m.role in ('owner','editor')
));

create policy "Room members can read file metadata"
on public.collab_files for select to authenticated
using (exists (select 1 from public.collab_members m
  where m.room_id = collab_files.room_id and m.user_id = auth.uid()));

create policy "Room members can read notes"
on public.collab_notes for select to authenticated
using (exists (select 1 from public.collab_members m
  where m.room_id = collab_notes.room_id and m.user_id = auth.uid()));

create policy "Editors and owners can create notes"
on public.collab_notes for insert to authenticated
with check (updated_by = auth.uid() and exists (
  select 1 from public.collab_members m
  where m.room_id = collab_notes.room_id and m.user_id = auth.uid()
  and m.role in ('owner','editor')
));

create policy "Editors and owners can update notes"
on public.collab_notes for update to authenticated
using (exists (select 1 from public.collab_members m
  where m.room_id = collab_notes.room_id and m.user_id = auth.uid()
  and m.role in ('owner','editor')))
with check (updated_by = auth.uid() and exists (
  select 1 from public.collab_members m
  where m.room_id = collab_notes.room_id and m.user_id = auth.uid()
  and m.role in ('owner','editor')
));

-- Intentionally no browser policies for collab_invites. Invite tokens must
-- be validated and redeemed by trusted server-side code using a secret key.
