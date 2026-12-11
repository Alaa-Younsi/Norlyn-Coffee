-- Editing an order after the confirmation call (owner's request, Dec 2026).
--
-- Customers often change their mind when the team calls to confirm: another
-- intensity, one more box, a different mix size, a new address. Until now the
-- only way was to cancel and ask them to order again.
--
-- 1. place_order's pricing is split into helpers that BOTH paths use, so an
--    edited order is priced by exactly the same rules as a new one — never by
--    a number typed in the dashboard (the browser only sends WHAT is ordered):
--      order_customer_check  customer fields → validated values
--      order_quote           lines → subtotal, free shipping?, units needed
--      order_stock_check     locks the products, refuses on missing stock
--      order_shipping        wilaya + delivery type → delivery fee
--      order_write_lines     the order_items rows (names/prices/costs snapshot)
--    place_order keeps its exact behaviour, order of checks and error codes.
--    The helpers are NOT callable from the browser (security definer + revoke).
--
-- 2. admin_edit_order(order, items, customer, apply):
--      * staff with the Orders section only;
--      * only while the order is pending or confirmed AND not yet handed to
--        the carrier (a parcel at ECOTRACK would no longer match the order);
--      * apply = false: a dry run — returns the new totals, changes nothing
--        (the dashboard shows them live while the admin edits);
--      * apply = true: gives the old lines' stock back, checks stock for the
--        new ones (the old units count as available), rewrites the lines and
--        the totals. Every change lands in the activity history through the
--        existing triggers on orders / order_items (0020).
--    No rate limit (the team is editing, not a shopper ordering).
--
-- Idempotent. Requires 0033 (mixes), 0035, 0037, 0039.

-- =============================================================== customer
create or replace function order_customer_check(
  customer jsonb,
  out name text, out phone text, out wilaya text, out city text,
  out delivery_type text, out language text)
language plpgsql
immutable
set search_path = public
as $$
begin
  name := btrim(coalesce(customer->>'name', ''));
  phone := btrim(coalesce(customer->>'phone', ''));
  wilaya := btrim(coalesce(customer->>'wilaya', ''));
  city := btrim(coalesce(customer->>'city', ''));
  delivery_type := coalesce(customer->>'delivery_type', 'home');
  language := coalesce(customer->>'language', 'fr');

  if char_length(name) < 2 or char_length(name) > 80 then
    raise exception 'ERR_INVALID_INPUT: name';
  end if;
  if phone !~ '^0[5-7][0-9]{8}$' then
    raise exception 'ERR_INVALID_INPUT: phone';
  end if;
  if char_length(city) < 1 or char_length(city) > 80 then
    raise exception 'ERR_INVALID_INPUT: city';
  end if;
  if delivery_type not in ('home', 'office') then
    raise exception 'ERR_INVALID_INPUT: delivery_type';
  end if;
  if language not in ('fr', 'ar', 'en') then
    language := 'fr';
  end if;
end;
$$;

-- ================================================================== quote
-- Validates every line and prices it SERVER-SIDE. `need` = units of each
-- product across ALL lines; `lines` = [{ unit, total }] in the input order.
create or replace function order_quote(
  items jsonb,
  out subtotal numeric, out free_ship boolean, out need jsonb, out lines jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_part jsonb;
  v_product products%rowtype;
  v_pack packs%rowtype;
  v_mix mix_offers%rowtype;
  v_qty int;
  v_pid text;
  v_unit numeric;
  v_line numeric;
  v_boxes int;
  v_n int;
  v_seen jsonb;
begin
  subtotal := 0;
  free_ship := false;
  need := '{}'::jsonb;
  lines := '[]'::jsonb;

  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'ERR_CART_EMPTY';
  end if;
  if jsonb_array_length(items) > 20 then
    raise exception 'ERR_PRODUCT_UNAVAILABLE: too many lines';
  end if;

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
      v_line := pack_line_total(v_unit, v_qty, v_pack.pricing);
      if coalesce((v_pack.pricing->>'free_shipping')::boolean, false) then
        free_ship := true;
      end if;
      for v_part in select * from jsonb_array_elements(v_pack.items) loop
        v_pid := v_part->>'product_id';
        need := jsonb_set(need, array[v_pid],
          to_jsonb(coalesce((need->>v_pid)::int, 0)
                   + greatest(coalesce((v_part->>'quantity')::int, 1), 1) * v_qty));
      end loop;

    elsif v_item ? 'mix_id' then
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
        need := jsonb_set(need, array[v_pid],
          to_jsonb(coalesce((need->>v_pid)::int, 0) + v_n * v_qty));
      end loop;
      v_unit := null;
      select (s->>'price')::numeric into v_unit
        from jsonb_array_elements(v_mix.sizes) s
        where (s->>'n')::int = v_boxes
        limit 1;
      if v_unit is null or v_unit < 0 then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: mix size %', v_boxes;
      end if;
      v_line := v_unit * v_qty;
      if v_mix.free_shipping then
        free_ship := true;
      end if;

    else
      select * into v_product from products
        where id = (v_item->>'product_id')::uuid and status = 'active';
      if not found then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: %', v_item->>'product_id';
      end if;
      -- same refusal as the 0023 order_items trigger, raised before any write
      -- so a dry run reports it too
      if v_product.packs_only then
        raise exception 'ERR_PRODUCT_UNAVAILABLE: packs only';
      end if;
      v_unit := v_product.price;
      v_line := v_product.price * v_qty;
      v_pid := v_product.id::text;
      need := jsonb_set(need, array[v_pid],
        to_jsonb(coalesce((need->>v_pid)::int, 0) + v_qty));
    end if;

    subtotal := subtotal + v_line;
    lines := lines || jsonb_build_array(jsonb_build_object('total', v_line, 'quantity', v_qty));
  end loop;
end;
$$;

-- ================================================================== stock
-- Locks every product touched, in a stable id order (no deadlock between two
-- concurrent carts), and refuses — never clamps — on insufficient stock.
-- `credit` = units this same order already holds (an edit gives them back).
create or replace function order_stock_check(need jsonb, credit jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pid text;
  v_units int;
  v_product products%rowtype;
begin
  for v_pid, v_units in
    select key, value::int from jsonb_each_text(need) order by key
  loop
    select * into v_product from products where id = v_pid::uuid for update;
    if not found or v_product.status <> 'active' then
      raise exception 'ERR_PRODUCT_UNAVAILABLE: %', v_pid;
    end if;
    if v_product.stock + coalesce((credit->>v_pid)::int, 0) < v_units then
      raise exception 'ERR_STOCK: %', v_product.slug;
    end if;
  end loop;
end;
$$;

-- =============================================================== shipping
create or replace function order_shipping(
  p_wilaya text, p_delivery_type text, p_subtotal numeric, p_free_ship boolean)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_delivery delivery_prices%rowtype;
  v_settings store_settings%rowtype;
  v_shipping numeric(10,2);
begin
  select * into v_delivery from delivery_prices where wilaya = p_wilaya;
  if not found then
    raise exception 'ERR_INVALID_INPUT: wilaya';
  end if;
  if not v_delivery.active then
    raise exception 'ERR_WILAYA_DISABLED: %', p_wilaya;
  end if;
  v_shipping := case p_delivery_type
    when 'office' then v_delivery.office_price
    else v_delivery.home_price
  end;
  select * into v_settings from store_settings where id = 1;
  if p_free_ship
     or (v_settings.free_ship_threshold is not null
         and p_subtotal >= v_settings.free_ship_threshold) then
    v_shipping := 0;
  end if;
  return v_shipping;
end;
$$;

-- ============================================================ order lines
-- Inserts the snapshotted order_items of an ALREADY QUOTED cart.
create or replace function order_write_lines(p_order_id uuid, items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_product products%rowtype;
  v_pack packs%rowtype;
  v_mix mix_offers%rowtype;
  v_qty int;
  v_unit numeric;
  v_line numeric;
  v_contents jsonb;
  v_cost numeric;
  v_boxes int;
begin
  for v_item in select * from jsonb_array_elements(items) loop
    v_qty := (v_item->>'quantity')::int;

    if v_item ? 'pack_id' then
      select * into v_pack from packs where id = (v_item->>'pack_id')::uuid;
      select q.unit into v_unit from pack_quote(v_pack.items, v_pack.pricing) q;
      v_line := pack_line_total(v_unit, v_qty, v_pack.pricing);

      -- contents listed in the pack's own order (0021 left it to the planner)
      select coalesce(jsonb_agg(jsonb_build_object(
               'product_id', p.id, 'slug', p.slug, 'name_fr', p.name_fr,
               'quantity', greatest(coalesce((e->>'quantity')::int, 1), 1)) order by e_pos), '[]'::jsonb),
             coalesce(sum(coalesce(c.cost_price, 0) * greatest(coalesce((e->>'quantity')::int, 1), 1)), 0)
        into v_contents, v_cost
        from jsonb_array_elements(v_pack.items) with ordinality as x(e, e_pos)
        join products p on p.id = (e->>'product_id')::uuid
        left join product_costs c on c.product_id = p.id;

      insert into order_items
        (order_id, product_id, pack_id, pack_contents, name_fr, name_ar, name_en,
         price, quantity, unit_cost, image_url)
      values
        (p_order_id, null, v_pack.id, v_contents,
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
        (p_order_id, null, v_mix.id, v_contents,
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
        (p_order_id, v_product.id, v_product.name_fr, v_product.name_ar, v_product.name_en,
         v_product.price, v_qty,
         left(v_item->>'color', 40), left(v_item->>'size', 40),
         (select url from product_images
            where product_id = v_product.id order by sort_order limit 1));
    end if;
  end loop;
end;
$$;

-- the helpers write orders / skip RLS: never callable from the browser
revoke all on function order_customer_check(jsonb) from public, anon, authenticated;
revoke all on function order_quote(jsonb) from public, anon, authenticated;
revoke all on function order_stock_check(jsonb, jsonb) from public, anon, authenticated;
revoke all on function order_shipping(text, text, numeric, boolean) from public, anon, authenticated;
revoke all on function order_write_lines(uuid, jsonb) from public, anon, authenticated;

-- ============================================================ place_order
-- Same behaviour as 0033, now through the helpers.
create or replace function place_order(items jsonb, customer jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  q record;
  v_shipping numeric(10,2);
  v_order_id uuid;
  v_order_number text;
  v_recent_10m int;
  v_recent_24h int;
  v_burst_1m int;
  v_burst_1h int;
  v_pid text;
  v_units int;
begin
  -- 0. Server-side customer validation (client zod/honeypot is bypassable)
  select * into c from order_customer_check(customer);

  -- 1a. Per-phone rate limit (cancelled orders still count)
  select count(*) into v_recent_10m from orders
    where customer_phone = c.phone and created_at > now() - interval '10 minutes';
  if v_recent_10m >= 3 then
    raise exception 'ERR_RATE_LIMIT: 10m';
  end if;
  select count(*) into v_recent_24h from orders
    where customer_phone = c.phone and created_at > now() - interval '24 hours';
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

  -- 2-4. Cart shape, every line validated and priced server-side
  select * into q from order_quote(items);

  -- 3b. Lock + stock
  perform order_stock_check(q.need);

  -- 5. Shipping
  v_shipping := order_shipping(c.wilaya, c.delivery_type, q.subtotal, q.free_ship);

  -- 6. Insert order + snapshotted items, decrement stock
  v_order_number := 'NRL-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(md5(gen_random_uuid()::text), 1, 10));

  insert into orders
    (order_number, customer_name, customer_phone, wilaya, city,
     subtotal, shipping, total, status, language, delivery_type)
  values
    (v_order_number, c.name, c.phone, c.wilaya, c.city,
     q.subtotal, v_shipping, q.subtotal + v_shipping, 'pending', c.language, c.delivery_type)
  returning id into v_order_id;

  perform order_write_lines(v_order_id, items);

  for v_pid, v_units in select key, value::int from jsonb_each_text(q.need) loop
    update products set stock = stock - v_units where id = v_pid::uuid;
  end loop;

  return v_order_number;
end;
$$;

grant execute on function place_order(jsonb, jsonb) to anon;

-- ======================================================= admin_edit_order
create or replace function admin_edit_order(
  p_order_id uuid, p_items jsonb, p_customer jsonb, p_apply boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order orders%rowtype;
  c record;
  q record;
  v_old jsonb;
  v_shipping numeric(10,2);
  v_pid text;
  v_units int;
begin
  if not has_section('orders') then
    raise exception 'ERR_FORBIDDEN';
  end if;

  select * into v_order from orders where id = p_order_id for update;
  if not found then
    raise exception 'ERR_NOT_FOUND';
  end if;
  if v_order.status not in ('pending', 'confirmed') then
    raise exception 'ERR_ORDER_LOCKED: status';
  end if;
  if v_order.tracking is not null then
    raise exception 'ERR_ORDER_LOCKED: carrier';
  end if;

  -- the order keeps the language the shopper ordered in
  select * into c from order_customer_check(
    coalesce(p_customer, '{}'::jsonb) || jsonb_build_object('language', v_order.language));
  select * into q from order_quote(p_items);

  -- units this order holds now (same rule as restock_cancelled_order, 0035)
  select coalesce(jsonb_object_agg(product_id, qty), '{}'::jsonb) into v_old
  from (
    select product_id::text, sum(qty)::int as qty
    from (
      select oi.product_id, oi.quantity as qty
      from order_items oi
      where oi.order_id = p_order_id and oi.product_id is not null
      union all
      select (x->>'product_id')::uuid, coalesce((x->>'quantity')::int, 0) * oi.quantity
      from order_items oi
      cross join lateral jsonb_array_elements(coalesce(oi.pack_contents, '[]'::jsonb)) x
      where oi.order_id = p_order_id and oi.product_id is null and x ? 'product_id'
    ) l
    group by product_id
  ) agg;

  perform order_stock_check(q.need, v_old);
  v_shipping := order_shipping(c.wilaya, c.delivery_type, q.subtotal, q.free_ship);

  if p_apply then
    -- old units back, then the new ones out
    for v_pid, v_units in select key, value::int from jsonb_each_text(v_old) loop
      update products set stock = stock + v_units where id = v_pid::uuid;
    end loop;
    delete from order_items where order_id = p_order_id;
    perform order_write_lines(p_order_id, p_items);
    for v_pid, v_units in select key, value::int from jsonb_each_text(q.need) loop
      update products set stock = stock - v_units where id = v_pid::uuid;
    end loop;

    update orders set
      customer_name = c.name,
      customer_phone = c.phone,
      wilaya = c.wilaya,
      city = c.city,
      delivery_type = c.delivery_type,
      subtotal = q.subtotal,
      shipping = v_shipping,
      total = q.subtotal + v_shipping
    where id = p_order_id;
  end if;

  return jsonb_build_object(
    'subtotal', q.subtotal,
    'shipping', v_shipping,
    'total', q.subtotal + v_shipping,
    'lines', q.lines,
    'applied', p_apply);
end;
$$;

revoke all on function admin_edit_order(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function admin_edit_order(uuid, jsonb, jsonb, boolean) to authenticated;
