-- Finances: product costs built from SOURCES, and advertising spend over a
-- period (owner's request, Nov 29 2026). The website ledger and the
-- physical-shop ledger stay completely separate: every row carries a scope.
--
-- 1. cost_components — a product's cost is the SUM of its sources ("capsules
--    vides 120", "café 180", "boîte 40"…). A trigger keeps the total in the
--    place everything already reads it from:
--      * website products → product_costs.cost_price (snapshotted onto every
--        order line by place_order / snapshot_order_item_cost, and summed for
--        coffrets and mixes from their contents);
--      * shop items       → store_products.cost_price (snapshotted by the till).
-- 2. ad_spends — a campaign's spend between two dates, in DA or in USD/EUR
--    with the rate actually paid. The ledger spreads it evenly over its days,
--    so any date range gets exactly its share, and lines it up with the orders
--    placed during the campaign (ROAS, cost per order, net after ads).
--
-- Costs and ad spend are private: staff with the matching section only.
-- Idempotent.

-- ================================================================ components
create table if not exists cost_components (
  id               uuid primary key default gen_random_uuid(),
  scope            text not null check (scope in ('online', 'store')),
  product_id       uuid references products(id) on delete cascade,
  store_product_id uuid references store_products(id) on delete cascade,
  label            text not null check (char_length(label) between 1 and 80),
  amount           numeric(12,2) not null default 0 check (amount >= 0),
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  -- exactly one owner, matching the scope
  check (
    (scope = 'online' and product_id is not null and store_product_id is null)
    or (scope = 'store' and store_product_id is not null and product_id is null)
  )
);

create index if not exists cost_components_product_idx on cost_components (product_id) where product_id is not null;
create index if not exists cost_components_store_idx on cost_components (store_product_id) where store_product_id is not null;

-- the total follows its sources: any insert / update / delete re-sums the owner
create or replace function sync_cost_from_components()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product uuid;
  v_store uuid;
begin
  for v_product, v_store in
    select x.product_id, x.store_product_id
    from (values
      (case when tg_op <> 'INSERT' then old.product_id end, case when tg_op <> 'INSERT' then old.store_product_id end),
      (case when tg_op <> 'DELETE' then new.product_id end, case when tg_op <> 'DELETE' then new.store_product_id end)
    ) as x(product_id, store_product_id)
  loop
    if v_product is not null and exists (select 1 from products where id = v_product) then
      insert into product_costs (product_id, cost_price)
      values (v_product, (select coalesce(sum(amount), 0) from cost_components where product_id = v_product))
      on conflict (product_id) do update set cost_price = excluded.cost_price;
    end if;
    if v_store is not null then
      update store_products
        set cost_price = (select coalesce(sum(amount), 0) from cost_components where store_product_id = v_store)
        where id = v_store;
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists cost_components_sync on cost_components;
create trigger cost_components_sync
  after insert or update or delete on cost_components
  for each row execute function sync_cost_from_components();

alter table cost_components enable row level security;

drop policy if exists "staff manage cost components" on cost_components;
create policy "staff manage cost components" on cost_components
  for all to authenticated
  using (case scope when 'online' then has_section('finance') or has_section('products') else has_section('store') end)
  with check (case scope when 'online' then has_section('finance') or has_section('products') else has_section('store') end);

-- a cost already typed the old way (one buy price) becomes the first source,
-- so nothing entered before is lost when the total starts following sources
insert into cost_components (scope, product_id, label, amount)
select 'online', pc.product_id, 'Prix d''achat', pc.cost_price
from product_costs pc
where pc.cost_price > 0
  and not exists (select 1 from cost_components c where c.product_id = pc.product_id);

insert into cost_components (scope, store_product_id, label, amount)
select 'store', sp.id, 'Prix d''achat', sp.cost_price
from store_products sp
where sp.cost_price > 0
  and not exists (select 1 from cost_components c where c.store_product_id = sp.id);

-- ================================================================ ad spends
create table if not exists ad_spends (
  id         uuid primary key default gen_random_uuid(),
  scope      text not null check (scope in ('online', 'store')),
  label      text not null check (char_length(label) between 1 and 120),
  platform   text not null default 'meta'
             check (platform in ('meta', 'tiktok', 'google', 'snapchat', 'influencer', 'other')),
  starts_on  date not null,
  ends_on    date not null,
  amount     numeric(12,2) not null check (amount >= 0),
  currency   text not null default 'DZD' check (currency in ('DZD', 'USD', 'EUR')),
  -- DA paid for 1 unit of `currency` (1 for DZD)
  rate       numeric(12,4) not null default 1 check (rate > 0),
  amount_dzd numeric(14,2) generated always as (round(amount * rate, 2)) stored,
  notes      text check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (ends_on - starts_on <= 730)
);

create index if not exists ad_spends_scope_period_idx on ad_spends (scope, starts_on, ends_on);

drop trigger if exists ad_spends_updated_at on ad_spends;
create trigger ad_spends_updated_at before update on ad_spends
  for each row execute function update_updated_at();

alter table ad_spends enable row level security;

drop policy if exists "staff manage ad spends" on ad_spends;
create policy "staff manage ad spends" on ad_spends
  for all to authenticated
  using (case scope when 'online' then has_section('finance') else has_section('store') end)
  with check (case scope when 'online' then has_section('finance') else has_section('store') end);

-- activity log (0020)
do $$
declare t text;
begin
  if to_regprocedure('public.log_admin_activity()') is null then return; end if;
  foreach t in array array['cost_components', 'ad_spends'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_activity', t);
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.log_admin_activity()',
      t || '_activity', t);
  end loop;
end $$;
