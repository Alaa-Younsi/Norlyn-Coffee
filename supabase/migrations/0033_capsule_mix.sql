-- The capsule MIX (owner's request, Nov 29 2026).
--
-- The 8 capsule boxes (Vert, Or, Brun, Noir, Noisette, Vanille, Caramel,
-- Chocolat) are no longer sold one box at a time. The shopper builds a mix of
-- ANY of them — e.g. 3 Noir + 3 Vanille — in one of three sizes, priced on the
-- TOTAL number of boxes:
--    6 boxes = 2 700 DA (450 / box)
--    8 boxes = 3 480 DA (435 / box)   — "Le plus populaire"
--   10 boxes = 4 200 DA (420 / box)   — "Meilleure offre"
-- Delivery is always charged (free_shipping false).
--
-- 1. `mix_offers`: one row per mix (allowed products + sizes/prices), edited
--    in Admin → Offres & packs. Same 'products' grant as packs.
-- 2. The 8 boxes become packs_only: the 0023 trigger refuses them as lines of
--    their own; they can only arrive inside a pack or a mix.
-- 3. place_order accepts a third line kind, `{ mix_id, quantity, items: [{
--    product_id, quantity }] }`, and prices it SERVER-SIDE from mix_offers:
--    every product must be allowed, the box count must be one of the sizes,
--    the browser's price is never read. Stock is checked across all lines.
--    One order_items row per mix (product_id null, mix_offer_id set,
--    pack_contents = what to put in the parcel).
--
-- 4. Replaces 0032's per-capsule offers (6/8/10 boxes of ONE capsule): those
--    24 packs go back to draft (kept, hidden — old orders still point at
--    them), and the 8 offers-only product pages that showed them in the buy
--    box are removed, so the product page shows the mix builder instead.
--
-- Idempotent. Requires 0021 (packs), 0023 (packs_only) and 0032.

-- ================================================================ mix_offers
create table if not exists mix_offers (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  status        text not null default 'draft' check (status in ('draft', 'published')),
  name_fr       text not null check (char_length(name_fr) between 1 and 120),
  name_ar       text check (char_length(name_ar) <= 120),
  name_en       text check (char_length(name_en) <= 120),
  -- the products a shopper may put in the mix
  product_ids   uuid[] not null default '{}',
  -- [{ n, price, badge?: {fr,ar,en}, note?: {fr,ar,en}, highlight?: bool }]
  -- n = total boxes, price = price of the whole mix of n boxes
  sizes         jsonb not null default '[]' check (jsonb_typeof(sizes) = 'array'),
  free_shipping boolean not null default false,
  max_per_order int not null default 5 check (max_per_order between 1 and 20),
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

drop trigger if exists mix_offers_updated_at on mix_offers;
create trigger mix_offers_updated_at before update on mix_offers
  for each row execute function update_updated_at();

alter table mix_offers enable row level security;

drop policy if exists "public read published mixes" on mix_offers;
create policy "public read published mixes" on mix_offers
  for select to anon, authenticated using (status = 'published');

drop policy if exists "staff manage mixes" on mix_offers;
create policy "staff manage mixes" on mix_offers
  for all to authenticated
  using (has_section('products')) with check (has_section('products'));

alter table order_items add column if not exists mix_offer_id uuid references mix_offers(id) on delete set null;

do $$
begin
  if to_regprocedure('public.log_admin_activity()') is null then return; end if;
  drop trigger if exists mix_offers_activity on public.mix_offers;
  create trigger mix_offers_activity after insert or update or delete on public.mix_offers
    for each row execute function public.log_admin_activity();
end $$;

-- ======================================================== the capsules + mix
update products set packs_only = true
where slug in ('moriva-vert', 'moriva-or', 'moriva-brun', 'moriva-noir',
               'moriva-noisette', 'moriva-vanille', 'moriva-caramel', 'moriva-chocolat');

insert into mix_offers (slug, status, name_fr, name_ar, name_en, product_ids, sizes, free_shipping, max_per_order, sort_order)
select 'mix-capsules', 'published',
  'Mix Moriva', 'تشكيلة موريفا', 'Moriva Mix',
  array(
    select p.id from products p
    join (values ('moriva-vert', 1), ('moriva-or', 2), ('moriva-brun', 3), ('moriva-noir', 4),
                 ('moriva-noisette', 5), ('moriva-vanille', 6), ('moriva-caramel', 7), ('moriva-chocolat', 8)) as o(slug, ord)
      on o.slug = p.slug
    order by o.ord
  ),
  $j$[
    {"n": 6,  "price": 2700, "note": {"fr": "L'essentiel pour commencer", "ar": "الأساسي للبداية", "en": "The essentials to start"}},
    {"n": 8,  "price": 3480, "highlight": true, "badge": {"fr": "Le plus populaire", "ar": "الأكثر طلباً", "en": "Most popular"}},
    {"n": 10, "price": 4200, "badge": {"fr": "Meilleure offre", "ar": "أفضل عرض", "en": "Best deal"}, "note": {"fr": "Le meilleur prix par boîte", "ar": "أفضل سعر للعلبة", "en": "The best price per box"}}
  ]$j$::jsonb,
  false, 5, 0
on conflict (slug) do nothing;

-- ============================================ retire 0032's single-capsule offers
update packs set status = 'draft'
where slug ~ '^moriva-(vert|or|brun|noir|noisette|vanille|caramel|chocolat)-x(6|8|10)$';

delete from product_pages pp
using products p
where p.id = pp.product_id
  and p.slug in ('moriva-vert', 'moriva-or', 'moriva-brun', 'moriva-noir',
                 'moriva-noisette', 'moriva-vanille', 'moriva-caramel', 'moriva-chocolat');

-- ================================================================ place_order
-- Copied from 0021 with ONE addition: the `mix_id` line kind (both passes).
create or replace function place_order(items jsonb, customer jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_phone text;
  v_wilaya text;
  v_city text;
  v_delivery_type text;
  v_language text;
  v_item jsonb;
  v_part jsonb;
  v_product products%rowtype;
  v_pack packs%rowtype;
  v_mix mix_offers%rowtype;
  v_qty int;
  v_line_count int;
  v_subtotal numeric(10,2) := 0;
  v_shipping numeric(10,2);
  v_total numeric(10,2);
  v_delivery delivery_prices%rowtype;
  v_settings store_settings%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_recent_10m int;
  v_recent_24h int;
  v_burst_1m int;
  v_burst_1h int;
  v_need jsonb := '{}'::jsonb;   -- product_id -> units needed across every line
  v_pid text;
  v_units int;
  v_unit numeric;
  v_line numeric;
  v_free_ship boolean := false;
  v_contents jsonb;
  v_cost numeric;
  v_boxes int;
  v_n int;
  v_seen jsonb;
begin
  -- 0. Server-side customer validation (client zod/honeypot is bypassable)
  v_name := btrim(coalesce(customer->>'name', ''));
  v_phone := btrim(coalesce(customer->>'phone', ''));
  v_wilaya := btrim(coalesce(customer->>'wilaya', ''));
  v_city := btrim(coalesce(customer->>'city', ''));
  v_delivery_type := coalesce(customer->>'delivery_type', 'home');
  v_language := coalesce(customer->>'language', 'fr');

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'ERR_INVALID_INPUT: name';
  end if;
  if v_phone !~ '^0[5-7][0-9]{8}$' then
    raise exception 'ERR_INVALID_INPUT: phone';
  end if;
  if char_length(v_city) < 1 or char_length(v_city) > 80 then
    raise exception 'ERR_INVALID_INPUT: city';
  end if;
  if v_delivery_type not in ('home', 'office') then
    raise exception 'ERR_INVALID_INPUT: delivery_type';
  end if;
  if v_language not in ('fr', 'ar', 'en') then
    v_language := 'fr';
  end if;

  -- 1a. Per-phone rate limit (cancelled orders still count)
  select count(*) into v_recent_10m from orders
    where customer_phone = v_phone and created_at > now() - interval '10 minutes';
  if v_recent_10m >= 3 then
    raise exception 'ERR_RATE_LIMIT: 10m';
  end if;
  select count(*) into v_recent_24h from orders
    where customer_phone = v_phone and created_at > now() - interval '24 hours';
  if v_recent_24h >= 10 then
    raise exception 'ERR_RATE_LIMIT: 24h';
  end if;

  -- 1b. Global burst circuit breaker (see 0015)
  select count(*) into v_burst_1m from orders
    where created_at > now() - interval '1 minute';
  select count(*) into v_burst_1h from orders
    where created_at > now() - interval '1 hour';
  if v_burst_1m >= 25 or v_burst_1h >= 250 then
    raise log 'place_order burst breaker tripped: %/min, %/hour', v_burst_1m, v_burst_1h;
    raise exception 'ERR_RATE_LIMIT: burst';
  end if;

  -- 2. Cart shape
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'ERR_CART_EMPTY';
  end if;
  v_line_count := jsonb_array_length(items);
  if v_line_count > 20 then
    raise exception 'ERR_PRODUCT_UNAVAILABLE: too many lines';
  end if;

  -- 3. First pass: validate every line, price it SERVER-SIDE, sum the units
  --    each product needs across ALL lines (single boxes + packs + mixes)
  for v_item in select * from jsonb_array_elements(items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 or v_qty > 20 then
      raise exception 'ERR_PRODUCT_UNAVAILABLE: quantity';
    end if;

    if v_item ? 'pack_id' then
      select * into v_pack from packs
        where id = (v_item->>'pack_id')::uuid and status = 'published'
          and (starts_at is null or starts_at <= now())
          and (ends_at is null or ends_at > now());
      if not found then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: pack %', v_item->>'pack_id';
      end if;
      if v_qty > v_pack.max_per_order then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: quantity';
      end if;
      select q.unit into v_unit from pack_quote(v_pack.items, v_pack.pricing) q;
      if v_unit is null then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: pack %', v_pack.slug;
      end if;
      v_subtotal := v_subtotal + pack_line_total(v_unit, v_qty, v_pack.pricing);
      if coalesce((v_pack.pricing->>'free_shipping')::boolean, false) then
        v_free_ship := true;
      end if;
      for v_part in select * from jsonb_array_elements(v_pack.items) loop
        v_pid := v_part->>'product_id';
        v_need := jsonb_set(v_need, array[v_pid],
          to_jsonb(coalesce((v_need->>v_pid)::int, 0)
                   + greatest(coalesce((v_part->>'quantity')::int, 1), 1) * v_qty));
      end loop;

    elsif v_item ? 'mix_id' then
      -- NEW in 0032: a mix the shopper composed — validated and priced here
      select * into v_mix from mix_offers
        where id = (v_item->>'mix_id')::uuid and status = 'published';
      if not found then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: mix %', v_item->>'mix_id';
      end if;
      if v_qty > v_mix.max_per_order then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: quantity';
      end if;
      if jsonb_typeof(v_item->'items') is distinct from 'array'
         or jsonb_array_length(v_item->'items') = 0
         or jsonb_array_length(v_item->'items') > 20 then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: mix contents';
      end if;
      v_boxes := 0;
      v_seen := '{}'::jsonb;
      for v_part in select * from jsonb_array_elements(v_item->'items') loop
        v_pid := v_part->>'product_id';
        if jsonb_typeof(v_part->'quantity') is distinct from 'number' then
          raise exception 'ERR_PRODUCT_UNAVAILABLE: mix contents';
        end if;
        v_n := (v_part->>'quantity')::int;
        if v_n < 1 or v_n > 50 or v_pid is null or v_seen ? v_pid
           or not (v_pid::uuid = any (v_mix.product_ids)) then
          raise exception 'ERR_PRODUCT_UNAVAILABLE: %', coalesce(v_pid, 'mix');
        end if;
        v_seen := v_seen || jsonb_build_object(v_pid, v_n);
        v_boxes := v_boxes + v_n;
        v_need := jsonb_set(v_need, array[v_pid],
          to_jsonb(coalesce((v_need->>v_pid)::int, 0) + v_n * v_qty));
      end loop;
      v_unit := null;
      select (s->>'price')::numeric into v_unit
        from jsonb_array_elements(v_mix.sizes) s
        where (s->>'n')::int = v_boxes
        limit 1;
      if v_unit is null or v_unit < 0 then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: mix size %', v_boxes;
      end if;
      v_subtotal := v_subtotal + v_unit * v_qty;
      if v_mix.free_shipping then
        v_free_ship := true;
      end if;

    else
      select * into v_product from products
        where id = (v_item->>'product_id')::uuid and status = 'active';
      if not found then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: %', v_item->>'product_id';
      end if;
      -- 4. Server-side price only — ignore any client-sent price
      v_subtotal := v_subtotal + v_product.price * v_qty;
      v_pid := v_product.id::text;
      v_need := jsonb_set(v_need, array[v_pid],
        to_jsonb(coalesce((v_need->>v_pid)::int, 0) + v_qty));
    end if;
  end loop;

  -- 3b. Lock every product touched (stable id order: no deadlock between two
  --     concurrent carts) and reject — never clamp — on insufficient stock
  for v_pid, v_units in
    select key, value::int from jsonb_each_text(v_need) order by key
  loop
    select * into v_product from products where id = v_pid::uuid for update;
    if not found or v_product.status <> 'active' then
      raise exception 'ERR_PRODUCT_UNAVAILABLE: %', v_pid;
    end if;
    if v_product.stock < v_units then
      raise exception 'ERR_STOCK: %', v_product.slug;
    end if;
  end loop;

  -- 5. Shipping from delivery_prices; unknown/disabled wilaya = rejected
  select * into v_delivery from delivery_prices where wilaya = v_wilaya;
  if not found then
    raise exception 'ERR_INVALID_INPUT: wilaya';
  end if;
  if not v_delivery.active then
    raise exception 'ERR_WILAYA_DISABLED: %', v_wilaya;
  end if;
  v_shipping := case v_delivery_type
    when 'office' then v_delivery.office_price
    else v_delivery.home_price
  end;

  select * into v_settings from store_settings where id = 1;
  if v_free_ship
     or (v_settings.free_ship_threshold is not null
         and v_subtotal >= v_settings.free_ship_threshold) then
    v_shipping := 0;
  end if;

  v_total := v_subtotal + v_shipping;

  -- 6. Insert order + snapshotted items, decrement stock
  v_order_number := 'NRL-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(md5(gen_random_uuid()::text), 1, 10));

  insert into orders
    (order_number, customer_name, customer_phone, wilaya, city,
     subtotal, shipping, total, status, language, delivery_type)
  values
    (v_order_number, v_name, v_phone, v_wilaya, v_city,
     v_subtotal, v_shipping, v_total, 'pending', v_language, v_delivery_type)
  returning id into v_order_id;

  for v_item in select * from jsonb_array_elements(items) loop
    v_qty := (v_item->>'quantity')::int;

    if v_item ? 'pack_id' then
      select * into v_pack from packs where id = (v_item->>'pack_id')::uuid;
      select q.unit into v_unit from pack_quote(v_pack.items, v_pack.pricing) q;
      v_line := pack_line_total(v_unit, v_qty, v_pack.pricing);

      select coalesce(jsonb_agg(jsonb_build_object(
               'product_id', p.id, 'slug', p.slug, 'name_fr', p.name_fr,
               'quantity', greatest(coalesce((e->>'quantity')::int, 1), 1))), '[]'::jsonb),
             coalesce(sum(coalesce(c.cost_price, 0) * greatest(coalesce((e->>'quantity')::int, 1), 1)), 0)
        into v_contents, v_cost
        from jsonb_array_elements(v_pack.items) e
        join products p on p.id = (e->>'product_id')::uuid
        left join product_costs c on c.product_id = p.id;

      insert into order_items
        (order_id, product_id, pack_id, pack_contents, name_fr, name_ar, name_en,
         price, quantity, unit_cost, image_url)
      values
        (v_order_id, null, v_pack.id, v_contents,
         v_pack.name_fr, coalesce(v_pack.name_ar, v_pack.name_fr), v_pack.name_en,
         round(v_line / v_qty, 2), v_qty, v_cost,
         coalesce(v_pack.cover_url,
           (select url from product_images
              where product_id = (v_pack.items->0->>'product_id')::uuid
              order by sort_order limit 1)));

    elsif v_item ? 'mix_id' then
      select * into v_mix from mix_offers where id = (v_item->>'mix_id')::uuid;

      select coalesce(jsonb_agg(jsonb_build_object(
               'product_id', p.id, 'slug', p.slug, 'name_fr', p.name_fr,
               'quantity', (e->>'quantity')::int) order by p.name_fr), '[]'::jsonb),
             coalesce(sum(coalesce(c.cost_price, 0) * (e->>'quantity')::int), 0),
             coalesce(sum((e->>'quantity')::int), 0)
        into v_contents, v_cost, v_boxes
        from jsonb_array_elements(v_item->'items') e
        join products p on p.id = (e->>'product_id')::uuid
        left join product_costs c on c.product_id = p.id;

      select (s->>'price')::numeric into v_unit
        from jsonb_array_elements(v_mix.sizes) s
        where (s->>'n')::int = v_boxes
        limit 1;

      insert into order_items
        (order_id, product_id, mix_offer_id, pack_contents, name_fr, name_ar, name_en,
         price, quantity, unit_cost, image_url)
      values
        (v_order_id, null, v_mix.id, v_contents,
         v_mix.name_fr || ' — ' || v_boxes || ' boîtes',
         coalesce(v_mix.name_ar, v_mix.name_fr) || ' — ' || v_boxes || ' علب',
         coalesce(v_mix.name_en, v_mix.name_fr) || ' — ' || v_boxes || ' boxes',
         v_unit, v_qty, v_cost,
         (select url from product_images
            where product_id = (v_item->'items'->0->>'product_id')::uuid
            order by sort_order limit 1));

    else
      select * into v_product from products where id = (v_item->>'product_id')::uuid;
      insert into order_items
        (order_id, product_id, name_fr, name_ar, name_en, price, quantity, color, size, image_url)
      values
        (v_order_id, v_product.id, v_product.name_fr, v_product.name_ar, v_product.name_en,
         v_product.price, v_qty,
         left(v_item->>'color', 40), left(v_item->>'size', 40),
         (select url from product_images
            where product_id = v_product.id order by sort_order limit 1));
    end if;
  end loop;

  for v_pid, v_units in select key, value::int from jsonb_each_text(v_need) loop
    update products set stock = stock - v_units where id = v_pid::uuid;
  end loop;

  return v_order_number;
end;
$$;

grant execute on function place_order(jsonb, jsonb) to anon;
