-- FairShare — Supabase schema (Postgres)
-- Run in Supabase: SQL Editor > New query, paste, Run.
-- Run it ONCE on the "FairShare" project (eu-west-1, Free plan).
-- It is idempotent for tables (CREATE TABLE IF NOT EXISTS) but policies
-- are dropped/recreated so re-running it is safe.
--
-- Auth: email magic link (Supabase Auth, no passwords stored in the app).
-- Access rule everywhere: you can only see/change rows for a house you
-- belong to (house_members). One house can never see another house's data.

-- ---------- helpers ----------
create extension if not exists "pgcrypto";

-- ---------- houses ----------
create table if not exists public.houses (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our house',
  notes text not null default '',
  pricing_per_house numeric(10,2) not null default 4.99,
  pricing_notes text not null default '',
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

-- ---------- house membership (who belongs to which house) ----------
create table if not exists public.house_members (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  unique (house_id, user_id)
);

-- ---------- housemates (people in the house; not all need a login) ----------
create table if not exists public.housemates (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  name text not null,
  user_id uuid references auth.users (id),
  created_at timestamptz not null default now()
);

-- ---------- chores ----------
create table if not exists public.chores (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  name text not null,
  -- assignee_housemate_id null = "Anyone" (joins the rota on first completion)
  assignee_housemate_id uuid references public.housemates (id) on delete set null,
  frequency_days integer not null default 7,
  due_date date not null,
  created_at timestamptz not null default now()
);

-- ---------- chore completions (fairness record) ----------
create table if not exists public.chore_completions (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  chore_id uuid references public.chores (id) on delete set null,
  chore_name text not null,
  completed_by_housemate_id uuid references public.housemates (id) on delete set null,
  completed_by_name text not null,
  completed_at timestamptz not null default now()
);

-- ---------- expenses (split bills) ----------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  description text not null,
  amount_pence integer not null check (amount_pence > 0),
  payer_housemate_id uuid references public.housemates (id) on delete set null,
  payer_name text not null,
  -- split among these housemate ids (JSON array of uuids); shares are equal,
  -- remainder pennies go to the payer, never silently to the first person.
  split_housemate_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------- settlements ("Mark paid") ----------
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  from_housemate_id uuid references public.housemates (id) on delete set null,
  from_name text not null,
  to_housemate_id uuid references public.housemates (id) on delete set null,
  to_name text not null,
  amount_pence integer not null check (amount_pence > 0),
  created_at timestamptz not null default now()
);

-- ---------- recurring bills ----------
create table if not exists public.recurring_bills (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  name text not null,
  amount_pence integer not null check (amount_pence > 0),
  payer_housemate_id uuid references public.housemates (id) on delete set null,
  payer_name text not null,
  day_of_month integer not null check (day_of_month between 1 and 31),
  next_due_date date not null,
  split_housemate_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------- invite codes (single-use, expiring) ----------
create table if not exists public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  code text not null unique,
  created_by uuid references auth.users (id),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

-- ---------- Launch guide progress ----------
create table if not exists public.launch_checks (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  step_key text not null,
  done boolean not null default false,
  unique (house_id, step_key)
);

-- ---------- Row Level Security ----------
alter table public.houses enable row level security;
alter table public.house_members enable row level security;
alter table public.housemates enable row level security;
alter table public.chores enable row level security;
alter table public.chore_completions enable row level security;
alter table public.expenses enable row level security;
alter table public.settlements enable row level security;
alter table public.recurring_bills enable row level security;
alter table public.invite_codes enable row level security;
alter table public.launch_checks enable row level security;

-- A user is a member of a house if a row exists in house_members.
create or replace function public.is_house_member(p_house_id uuid)
returns boolean language sql stable security definer as $$
  select exists (
    select 1 from public.house_members
    where house_id = p_house_id and user_id = auth.uid()
  );
$$;

-- Drop old policies so this file can be re-run safely.
drop policy if exists "members can read their houses" on public.houses;
drop policy if exists "members can update their houses" on public.houses;
drop policy if exists "any signed-in user can create a house" on public.houses;
drop policy if exists "members can read membership" on public.house_members;
drop policy if exists "members can add members" on public.house_members;
drop policy if exists "members can manage housemates" on public.housemates;
drop policy if exists "members can manage chores" on public.chores;
drop policy if exists "members can manage completions" on public.chore_completions;
drop policy if exists "members can manage expenses" on public.expenses;
drop policy if exists "members can manage settlements" on public.settlements;
drop policy if exists "members can manage recurring bills" on public.recurring_bills;
drop policy if exists "members can manage invites" on public.invite_codes;
drop policy if exists "members can manage launch checks" on public.launch_checks;

create policy "members can read their houses" on public.houses
  for select using (public.is_house_member(id));
create policy "members can update their houses" on public.houses
  for update using (public.is_house_member(id));
create policy "any signed-in user can create a house" on public.houses
  for insert with check (auth.uid() is not null);

create policy "members can read membership" on public.house_members
  for select using (public.is_house_member(house_id));
create policy "members can add members" on public.house_members
  for insert with check (public.is_house_member(house_id) or user_id = auth.uid());

create policy "members can manage housemates" on public.housemates
  for all using (public.is_house_member(house_id));

create policy "members can manage chores" on public.chores
  for all using (public.is_house_member(house_id));

create policy "members can manage completions" on public.chore_completions
  for all using (public.is_house_member(house_id));

create policy "members can manage expenses" on public.expenses
  for all using (public.is_house_member(house_id));

create policy "members can manage settlements" on public.settlements
  for all using (public.is_house_member(house_id));

create policy "members can manage recurring bills" on public.recurring_bills
  for all using (public.is_house_member(house_id));

create policy "members can manage invites" on public.invite_codes
  for all using (public.is_house_member(house_id));

create policy "members can manage launch checks" on public.launch_checks
  for all using (public.is_house_member(house_id));

-- ---------- Realtime (so two phones update live) ----------
-- In Supabase Dashboard: Database > Replication, enable replication for
-- houses, housemates, chores, chore_completions, expenses, settlements,
-- recurring_bills. Or run:
--   alter publication supabase_realtime add table public.chores;
-- (one line per table above) — optional; the app also refetches after writes.

-- ---------- Seed: Launch guide steps ----------
-- The app upserts these on first load, with 'mvp' already done (it was
-- ticked off in the Muse prototype on 2026-12-08). Nothing else is seeded:
-- a new house starts empty, ready for Brooke and her housemates to set up.
