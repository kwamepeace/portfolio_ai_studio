-- Faith & growth: devotion days, prayers, disciplines and stewardship settings.
-- One table, with the record type (`kind`) inside the JSON payload, mirroring
-- the shape and RLS of the other Life OS tables so the sync engine carries it
-- unchanged. Data is plaintext JSON protected by auth + RLS, like the rest.
create table if not exists public.faith (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  encrypted_data text not null,
  created_at timestamptz default now(),
  updated_at timestamptz not null default now()
);

alter table public.faith enable row level security;

drop policy if exists "faith owner" on public.faith;
create policy "faith owner" on public.faith
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.faith to authenticated;

-- The sync engine pulls by updated_at, so that lookup must be indexed.
create index if not exists faith_user_updated_idx
  on public.faith (user_id, updated_at desc);
