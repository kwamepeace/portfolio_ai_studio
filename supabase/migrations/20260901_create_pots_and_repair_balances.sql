-- Savings pots are first-class places where the user's money can sit.
--
-- The UI began writing pot definitions and account keys such as
-- `pot:<uuid>` before the remote schema supported either. The local-first
-- mirror made those writes appear successful, but Supabase rejected them.
-- This migration adds the missing schema and reconstructs recoverable pots
-- from the two-sided transfer entries already present in the ledger.

create table if not exists public.pots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  encrypted_data text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pots enable row level security;

drop policy if exists "pots owner" on public.pots;
create policy "pots owner" on public.pots
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists pots_user_updated_idx
  on public.pots (user_id, updated_at desc);

grant select, insert, update, delete
  on public.pots to authenticated;

-- Replace the old core-account-only CHECK constraint. Find it by the column it
-- covers rather than assuming PostgreSQL's generated constraint name.
do $$
declare
  constraint_name text;
  account_attnum smallint;
begin
  select attnum
    into account_attnum
    from pg_attribute
   where attrelid = 'public.account_balances'::regclass
     and attname = 'account'
     and not attisdropped;

  for constraint_name in
    select conname
      from pg_constraint
     where conrelid = 'public.account_balances'::regclass
       and contype = 'c'
       and account_attnum = any (conkey)
  loop
    execute format(
      'alter table public.account_balances drop constraint %I',
      constraint_name
    );
  end loop;
end $$;

alter table public.account_balances
  add constraint account_balances_account_key_check
  check (
    account in ('momo', 'bank', 'cash')
    or account ~* '^pot:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  );

-- Recover pot definitions from transfer metadata. A pot id appears either as
-- the transaction account or as the linked counter-account. The human label is
-- retained in the transfer source (for example, "MoMo → Emergency fund").
with parsed_transactions as (
  select
    user_id,
    created_at,
    updated_at,
    encrypted_data::jsonb as data
  from public.transactions
  where encrypted_data like '%pot:%'
),
pot_references as (
  select
    user_id,
    case
      when data->>'account' like 'pot:%'
        then substring(data->>'account' from 5)
      when data#>>'{transfer,counter}' like 'pot:%'
        then substring(data#>>'{transfer,counter}' from 5)
    end as pot_id_text,
    nullif(
      btrim(
        regexp_replace(
          coalesce(data->>'source', ''),
          '^(MoMo|Bank|Cash)[[:space:]]*→[[:space:]]*|[[:space:]]*→[[:space:]]*(MoMo|Bank|Cash)$',
          '',
          'i'
        )
      ),
      ''
    ) as label,
    created_at,
    updated_at
  from parsed_transactions
),
valid_pot_references as (
  select *
  from pot_references
  where pot_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
)
insert into public.pots (id, user_id, encrypted_data, created_at, updated_at)
select
  pot_id_text::uuid,
  user_id,
  jsonb_build_object(
    'label',
    coalesce(max(label) filter (where label is not null), 'Recovered savings'),
    'note',
    'Recovered from savings transfer history'
  )::text,
  coalesce(min(created_at), now()),
  now()
from valid_pot_references
group by user_id, pot_id_text
on conflict (id) do nothing;

-- Recover a missing pot balance by netting every transfer leg whose account is
-- that pot. Preserve a non-zero existing balance because it may include a
-- manual correction that is not represented in the transaction ledger.
with parsed_transactions as (
  select
    user_id,
    updated_at,
    encrypted_data::jsonb as data
  from public.transactions
  where encrypted_data like '%pot:%'
),
pot_ledger_balances as (
  select
    user_id,
    data->>'account' as account,
    sum(
      case data->>'type'
        when 'in' then coalesce((data->>'amount')::numeric, 0)
        when 'out' then -coalesce((data->>'amount')::numeric, 0)
        else 0
      end
    ) as amount,
    max(updated_at) as updated_at
  from parsed_transactions
  where data->>'account' ~* '^pot:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  group by user_id, data->>'account'
)
insert into public.account_balances (user_id, account, amount, updated_at)
select user_id, account, amount, now()
from pot_ledger_balances
on conflict (user_id, account) do update
  set amount = excluded.amount,
      updated_at = greatest(public.account_balances.updated_at, excluded.updated_at)
  where public.account_balances.amount = 0;
