-- Recurring transaction rules. These describe what *should* happen on a
-- schedule; they never post money on their own except where explicitly marked
-- auto_post, because inventing transactions that did not occur is how a ledger
-- silently stops matching reality.
create table if not exists public.recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  encrypted_data text not null,
  created_at timestamptz default now(),
  updated_at timestamptz not null default now()
);

alter table public.recurring enable row level security;

drop policy if exists "recurring owner" on public.recurring;
create policy "recurring owner" on public.recurring
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists recurring_user_updated_idx
  on public.recurring (user_id, updated_at desc);
