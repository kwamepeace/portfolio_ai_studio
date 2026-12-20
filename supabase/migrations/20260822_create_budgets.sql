-- Per-category monthly spending caps. Mirrors the shape and RLS of the other
-- Life OS tables so the existing sync engine can carry it unchanged.
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  encrypted_data text not null,
  created_at timestamptz default now(),
  updated_at timestamptz not null default now()
);

alter table public.budgets enable row level security;

drop policy if exists "budgets owner" on public.budgets;
create policy "budgets owner" on public.budgets
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- The sync engine pulls by updated_at, so that lookup must be indexed.
create index if not exists budgets_user_updated_idx
  on public.budgets (user_id, updated_at desc);
