-- A savings movement is a financial transaction, not a sequence of unrelated
-- browser writes. This ledger gives every movement one idempotency key, while
-- move_savings updates the ledger, activity history, and both balances inside
-- the same short PostgreSQL transaction.

-- Existing production databases may still reject pot:<uuid> balance keys.
-- Replace every account-column CHECK safely before the RPC begins using them.
do $$
declare
  constraint_name text;
  account_attnum smallint;
begin
  select attnum into account_attnum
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
  on public.savings_transfers (user_id, pot_id, date desc);
create index if not exists savings_transfers_pot_id_idx
  on public.savings_transfers (pot_id);
create index if not exists savings_transfers_updated_idx
  on public.savings_transfers (updated_at desc);

grant select, insert, update on public.savings_transfers to authenticated;

-- Backfill one canonical movement per shared transfer id. Either generic
-- transaction leg is sufficient, but the pot-side leg is preferred when both
-- survived the old local-first sync process.
with parsed as (
  select
    user_id,
    date,
    created_at,
    updated_at,
    encrypted_data::jsonb as data
  from public.transactions
  where encrypted_data like '%"transfer"%'
    and encrypted_data like '%pot:%'
), candidates as (
  select
    (data#>>'{transfer,id}')::uuid as id,
    user_id,
    case
      when data->>'account' like 'pot:%' then substring(data->>'account' from 5)::uuid
      else substring(data#>>'{transfer,counter}' from 5)::uuid
    end as pot_id,
    case
      when data->>'account' like 'pot:%' and data->>'type' = 'in' then 'in'
      when data->>'account' like 'pot:%' then 'out'
      when data->>'type' = 'out' then 'in'
      else 'out'
    end as direction,
    case
      when data->>'account' like 'pot:%' then data#>>'{transfer,counter}'
      else data->>'account'
    end as account,
    (data->>'amount')::numeric as amount,
    date,
    created_at,
    updated_at,
    row_number() over (
      partition by user_id, data#>>'{transfer,id}'
      order by (data->>'account' like 'pot:%') desc, created_at
    ) as preferred_leg
  from parsed
  where data#>>'{transfer,id}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and (
      data->>'account' ~* '^pot:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or data#>>'{transfer,counter}' ~* '^pot:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
    and data->>'amount' ~ '^[0-9]+([.][0-9]+)?$'
)
insert into public.savings_transfers (
  id, user_id, pot_id, direction, account, amount, date, created_at, updated_at
)
select id, user_id, pot_id, direction, account, amount, date, created_at, updated_at
from candidates
where preferred_leg = 1
  and account in ('momo', 'bank', 'cash')
  and amount > 0
on conflict (id) do nothing;

-- account_balances is a fast current-state cache; the immutable ledger remains
-- authoritative and can rebuild the cache at any time.
insert into public.account_balances (user_id, account, amount, updated_at)
select
  user_id,
  'pot:' || pot_id::text,
  sum(case direction when 'in' then amount else -amount end),
  now()
from public.savings_transfers
group by user_id, pot_id
on conflict (user_id, account) do update
set amount = excluded.amount,
    updated_at = excluded.updated_at;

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

  -- A retried request with the same id is a read, not a second movement.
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

  -- Lock both rows in stable key order, then update them in one statement.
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
