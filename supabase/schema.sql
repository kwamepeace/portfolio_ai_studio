-- ============================================================
-- Life OS — Supabase Database Schema
-- Run this in Supabase SQL Editor (Dashboard > SQL Editor)
--
-- For FRESH setups: run this entire file.
-- For EXISTING setups: see the "Migrations for existing databases"
-- section at the bottom — run only those ALTER TABLE statements.
-- ============================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- ── transactions ────────────────────────────────────────────
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  date          date not null,
  encrypted_data text not null,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()   -- required for offline sync cursor
);

alter table public.transactions enable row level security;

drop policy if exists "Owner only" on public.transactions;
create policy "Owner only" on public.transactions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists transactions_date_idx    on public.transactions(date desc);
create index if not exists transactions_user_idx    on public.transactions(user_id);
create index if not exists transactions_updated_idx on public.transactions(updated_at desc);

-- ── investments ─────────────────────────────────────────────
create table if not exists public.investments (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  asset_class   text not null check (asset_class in ('local_stock', 'foreign_stock', 'crypto', 'fund')),
  ticker        text not null,
  encrypted_data text not null,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.investments enable row level security;

drop policy if exists "Owner only" on public.investments;
create policy "Owner only" on public.investments
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create unique index if not exists investments_user_ticker_idx on public.investments(user_id, ticker);
create index        if not exists investments_updated_idx     on public.investments(updated_at desc);

-- ── debts ────────────────────────────────────────────────────
create table if not exists public.debts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  encrypted_data text not null,
  is_closed     boolean default false,
  due_date      date,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.debts enable row level security;

drop policy if exists "Owner only" on public.debts;
create policy "Owner only" on public.debts
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists debts_updated_idx on public.debts(updated_at desc);

-- ── journal ──────────────────────────────────────────────────
create table if not exists public.journal (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  date          date not null,
  encrypted_data text not null,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.journal enable row level security;

drop policy if exists "Owner only" on public.journal;
create policy "Owner only" on public.journal
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create unique index if not exists journal_user_date_idx on public.journal(user_id, date);
create index        if not exists journal_updated_idx   on public.journal(updated_at desc);

-- ── tasks (daily planner) ────────────────────────────────────
create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  date          date not null,
  encrypted_data text not null,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.tasks enable row level security;

drop policy if exists "Owner only" on public.tasks;
create policy "Owner only" on public.tasks
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create unique index if not exists tasks_user_date_idx on public.tasks(user_id, date);
create index        if not exists tasks_updated_idx   on public.tasks(updated_at desc);

-- ── vault_items ──────────────────────────────────────────────
create table if not exists public.vault_items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  item_type     text not null check (item_type in ('document', 'password', 'note')),
  label         text not null,
  encrypted_data text not null,
  storage_path  text,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.vault_items enable row level security;

drop policy if exists "Owner only" on public.vault_items;
create policy "Owner only" on public.vault_items
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── earnings (side income / money made independently) ───────
create table if not exists public.earnings (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null default auth.uid(),
  encrypted_data text not null,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

alter table public.earnings enable row level security;

drop policy if exists "Owner only" on public.earnings;
create policy "Owner only" on public.earnings
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists earnings_user_idx    on public.earnings(user_id);
create index if not exists earnings_updated_idx on public.earnings(updated_at desc);

-- ── account_balances ──────────────────────────────────────────
create table if not exists public.account_balances (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete cascade not null default auth.uid(),
  account    text not null check (
    account in ('momo', 'bank', 'cash')
    or account ~* '^pot:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ),
  amount     numeric not null default 0,
  updated_at timestamptz default now(),
  unique (user_id, account)
);

alter table public.account_balances enable row level security;

drop policy if exists "Owner only" on public.account_balances;
create policy "Owner only" on public.account_balances
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists account_balances_updated_idx on public.account_balances(updated_at desc);

-- ── savings pots ──────────────────────────────────────────────
create table if not exists public.pots (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade not null default auth.uid(),
  encrypted_data text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.pots enable row level security;

drop policy if exists "pots owner" on public.pots;
create policy "pots owner" on public.pots
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists pots_user_updated_idx
  on public.pots(user_id, updated_at desc);

-- ── canonical savings transfer ledger ──────────────────────
create table if not exists public.savings_transfers (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pot_id     uuid not null references public.pots(id) on delete restrict,
  direction  text not null check (direction in ('in', 'out')),
  account    text not null check (account in ('momo', 'bank', 'cash')),
  amount     numeric(14, 2) not null check (amount > 0),
  date       date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.savings_transfers enable row level security;

drop policy if exists "savings transfers owner" on public.savings_transfers;
create policy "savings transfers owner" on public.savings_transfers
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists savings_transfers_user_pot_date_idx
  on public.savings_transfers(user_id, pot_id, date desc);
create index if not exists savings_transfers_pot_id_idx
  on public.savings_transfers(pot_id);
create index if not exists savings_transfers_updated_idx
  on public.savings_transfers(updated_at desc);

-- ── board_cards ───────────────────────────────────────────────
create table if not exists public.board_cards (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade not null default auth.uid(),
  status         text not null check (status in ('backlog', 'todo', 'in_progress', 'done')) default 'todo',
  position       integer not null default 0,
  encrypted_data text not null,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

alter table public.board_cards enable row level security;

drop policy if exists "Owner only" on public.board_cards;
create policy "Owner only" on public.board_cards
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists board_cards_user_status_idx on public.board_cards(user_id, status);
create index if not exists board_cards_updated_idx     on public.board_cards(updated_at desc);

-- ── goals ─────────────────────────────────────────────────────
create table if not exists public.goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade not null default auth.uid(),
  encrypted_data text not null,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

alter table public.goals enable row level security;

drop policy if exists "Owner only" on public.goals;
create policy "Owner only" on public.goals
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists goals_user_idx    on public.goals(user_id);
create index if not exists goals_updated_idx on public.goals(updated_at desc);

-- ── subscriptions ─────────────────────────────────────────────
create table if not exists public.subscriptions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade not null default auth.uid(),
  encrypted_data text not null,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

alter table public.subscriptions enable row level security;

drop policy if exists "Owner only" on public.subscriptions;
create policy "Owner only" on public.subscriptions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists subscriptions_user_idx    on public.subscriptions(user_id);
create index if not exists subscriptions_updated_idx on public.subscriptions(updated_at desc);

-- ── Role grants ───────────────────────────────────────────────
-- Supabase's dashboard auto-grants these when you create tables through the UI.
-- Tables created via the SQL editor need them added explicitly — otherwise the
-- `authenticated` role can't INSERT/UPDATE even with a permissive RLS policy,
-- which manifests as a 403 Forbidden from the REST API.
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete
  on public.transactions      to authenticated;
grant select, insert, update, delete
  on public.investments       to authenticated;
grant select, insert, update, delete
  on public.debts             to authenticated;
grant select, insert, update, delete
  on public.journal           to authenticated;
grant select, insert, update, delete
  on public.tasks             to authenticated;
grant select, insert, update, delete
  on public.vault_items       to authenticated;
grant select, insert, update, delete
  on public.earnings          to authenticated;
grant select, insert, update, delete
  on public.account_balances  to authenticated;
grant select, insert, update, delete
  on public.pots              to authenticated;
grant select, insert, update
  on public.savings_transfers to authenticated;
grant select, insert, update, delete
  on public.board_cards       to authenticated;
grant select, insert, update, delete
  on public.goals             to authenticated;
grant select, insert, update, delete
  on public.subscriptions     to authenticated;

-- ── atomic savings transfer ─────────────────────────────────
create or replace function public.move_savings(
  p_transfer_id uuid,
  p_pot_id uuid,
  p_pot_label text,
  p_direction text,
  p_account text,
  p_amount numeric,
  p_date date default current_date
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_pot_account text := 'pot:' || p_pot_id::text;
  v_from text;
  v_to text;
  v_from_balance numeric;
  v_pot_balance numeric;
  v_account_balance numeric;
  v_inserted uuid;
  v_existing public.savings_transfers%rowtype;
  v_label text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_direction not in ('in', 'out') then
    raise exception 'direction must be in or out' using errcode = '22023';
  end if;
  if p_account not in ('momo', 'bank', 'cash') then
    raise exception 'account must be momo, bank, or cash' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be above zero' using errcode = '22023';
  end if;

  insert into public.pots (id, user_id, encrypted_data)
  values (
    p_pot_id,
    v_user_id,
    jsonb_build_object('label', coalesce(nullif(btrim(p_pot_label), ''), 'Savings'))::text
  )
  on conflict (id) do nothing;

  if not exists (
    select 1 from public.pots where id = p_pot_id and user_id = v_user_id
  ) then
    raise exception 'Savings pot does not belong to this user' using errcode = '42501';
  end if;

  insert into public.savings_transfers (
    id, user_id, pot_id, direction, account, amount, date
  ) values (
    p_transfer_id, v_user_id, p_pot_id, p_direction, p_account, p_amount, p_date
  )
  on conflict (id) do nothing
  returning id into v_inserted;

  if v_inserted is null then
    select * into v_existing
    from public.savings_transfers
    where id = p_transfer_id and user_id = v_user_id;

    if not found then
      raise exception 'Transfer id is already owned by another user' using errcode = '23505';
    end if;
    if v_existing.pot_id <> p_pot_id
      or v_existing.direction <> p_direction
      or v_existing.account <> p_account
      or v_existing.amount <> p_amount
      or v_existing.date <> p_date then
      raise exception 'Transfer id was already used for different details' using errcode = '23505';
    end if;

    select amount into v_pot_balance
    from public.account_balances
    where user_id = v_user_id and account = v_pot_account;
    select amount into v_account_balance
    from public.account_balances
    where user_id = v_user_id and account = p_account;
    return jsonb_build_object(
      'transfer_id', p_transfer_id,
      'pot_balance', coalesce(v_pot_balance, 0),
      'account_balance', coalesce(v_account_balance, 0),
      'replayed', true
    );
  end if;

  insert into public.account_balances (user_id, account, amount)
  values
    (v_user_id, p_account, 0),
    (v_user_id, v_pot_account, 0)
  on conflict (user_id, account) do nothing;

  perform 1
  from public.account_balances
  where user_id = v_user_id and account in (p_account, v_pot_account)
  order by account
  for update;

  v_from := case when p_direction = 'in' then p_account else v_pot_account end;
  v_to := case when p_direction = 'in' then v_pot_account else p_account end;

  select amount into v_from_balance
  from public.account_balances
  where user_id = v_user_id and account = v_from;

  if v_from_balance < p_amount then
    raise exception 'Insufficient balance in %', v_from using errcode = '23514';
  end if;

  update public.account_balances
  set amount = amount + case account
    when v_from then -p_amount
    when v_to then p_amount
    else 0
  end,
  updated_at = now()
  where user_id = v_user_id and account in (v_from, v_to);

  v_label := case when p_direction = 'in'
    then initcap(p_account) || ' → ' || p_pot_label
    else p_pot_label || ' → ' || initcap(p_account)
  end;

  insert into public.transactions (user_id, date, encrypted_data)
  values
  (
    v_user_id,
    p_date,
    jsonb_build_object(
      'type', 'out', 'source', v_label, 'amount', p_amount,
      'account', v_from, 'kind', 'saving', 'note', '',
      'transfer', jsonb_build_object('id', p_transfer_id, 'role', 'from', 'counter', v_to)
    )::text
  ),
  (
    v_user_id,
    p_date,
    jsonb_build_object(
      'type', 'in', 'source', v_label, 'amount', p_amount,
      'account', v_to, 'kind', 'saving', 'note', '',
      'transfer', jsonb_build_object('id', p_transfer_id, 'role', 'to', 'counter', v_from)
    )::text
  );

  select amount into v_pot_balance
  from public.account_balances
  where user_id = v_user_id and account = v_pot_account;
  select amount into v_account_balance
  from public.account_balances
  where user_id = v_user_id and account = p_account;

  return jsonb_build_object(
    'transfer_id', p_transfer_id,
    'pot_balance', v_pot_balance,
    'account_balance', v_account_balance,
    'replayed', false
  );
end;
$$;

revoke all on function public.move_savings(uuid, uuid, text, text, text, numeric, date) from public;
revoke all on function public.move_savings(uuid, uuid, text, text, text, numeric, date) from anon;
grant execute on function public.move_savings(uuid, uuid, text, text, text, numeric, date) to authenticated;

-- ── Supabase Storage bucket for vault files ──────────────────
-- Run this separately or via Storage UI:
-- insert into storage.buckets (id, name, public) values ('vault', 'vault', false);
-- create policy "Owner only" on storage.objects for all
--   using (auth.uid()::text = (storage.foldername(name))[1]);

-- ============================================================
-- Migrations for EXISTING databases
-- Run these ALTER TABLE statements if your tables already exist
-- and you are seeing 403 errors or stale data in the dashboard.
-- ============================================================

-- Add updated_at to tables that were created without it:
alter table public.transactions      add column if not exists updated_at timestamptz default now();
alter table public.investments       add column if not exists updated_at timestamptz default now();
alter table public.debts             add column if not exists updated_at timestamptz default now();
alter table public.journal           add column if not exists updated_at timestamptz default now();
alter table public.tasks             add column if not exists updated_at timestamptz default now();
alter table public.vault_items       add column if not exists updated_at timestamptz default now();
alter table public.earnings          add column if not exists updated_at timestamptz default now();

-- Create indexes for the new columns (safe to run even if they exist):
create index if not exists transactions_updated_idx      on public.transactions(updated_at desc);
create index if not exists investments_updated_idx       on public.investments(updated_at desc);
create index if not exists debts_updated_idx             on public.debts(updated_at desc);
create index if not exists journal_updated_idx           on public.journal(updated_at desc);
create index if not exists tasks_updated_idx             on public.tasks(updated_at desc);
create index if not exists earnings_updated_idx          on public.earnings(updated_at desc);
create index if not exists account_balances_updated_idx  on public.account_balances(updated_at desc);
create index if not exists board_cards_updated_idx       on public.board_cards(updated_at desc);
create index if not exists goals_updated_idx             on public.goals(updated_at desc);
create index if not exists subscriptions_updated_idx     on public.subscriptions(updated_at desc);
