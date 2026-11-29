-- Pre-launch audit (Nov 29 2026): cancelling an order of a COFFRET offer or a
-- capsule MIX never gave its stock back.
--
-- The 0003 trigger only credits lines with a product_id. Pack lines (0021) and
-- mix lines (0033) have product_id null — what was taken from stock is in
-- their `pack_contents` snapshot ([{ product_id, quantity }] per ONE pack /
-- mix). Since 0032/0033 every product is sold that way, so a cancelled order
-- (COD refusals are common) silently lowered stock for good.
--
-- Same rules as before: credit only on the transition INTO 'cancelled', so
-- re-saving a cancelled order can't double-credit. Contents are multiplied by
-- the line quantity (2 mixes of 8 = 16 boxes back).
--
-- Idempotent (create or replace; the 0003 trigger keeps calling it).

create or replace function restock_cancelled_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update products p
      set stock = p.stock + back.qty
      from (
        select product_id, sum(qty)::int as qty
        from (
          -- single boxes
          select oi.product_id, oi.quantity as qty
          from order_items oi
          where oi.order_id = new.id and oi.product_id is not null
          union all
          -- coffret offers and capsule mixes: their snapshotted contents
          select (c->>'product_id')::uuid, coalesce((c->>'quantity')::int, 0) * oi.quantity
          from order_items oi
          cross join lateral jsonb_array_elements(coalesce(oi.pack_contents, '[]'::jsonb)) c
          where oi.order_id = new.id and oi.product_id is null
            and c ? 'product_id'
        ) lines
        group by product_id
      ) back
      where p.id = back.product_id;
  end if;
  return new;
end;
$$;
