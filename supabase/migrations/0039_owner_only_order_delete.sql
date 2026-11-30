-- Deleting orders is the OWNER's alone (Nov 30 2026).
--
-- Until now "admin manage orders" was `for all`, so any worker with the
-- orders section could delete orders (one by one or "Tout supprimer"). Staff
-- keep reading, editing and changing statuses; only DELETE moves to
-- is_owner(). The dashboard hides the delete controls from workers too, but
-- this is the rule that actually holds.
--
-- Deleting an order whose goods never left (pending / confirmed) now gives
-- its stock back — the same contents rule as a cancellation (0035): single
-- boxes by product_id, coffrets and mixes by their pack_contents snapshot.
-- Shipped / delivered goods are gone, and a cancelled order was already
-- credited when it was cancelled, so those change nothing.
--
-- Idempotent.

-- ---------------------------------------------------------------- orders
drop policy if exists "admin manage orders" on orders;
drop policy if exists "orders staff insert" on orders;
drop policy if exists "orders staff update" on orders;
drop policy if exists "orders owner delete" on orders;

create policy "orders staff insert" on orders
  for insert to authenticated with check (has_section('orders'));
create policy "orders staff update" on orders
  for update to authenticated using (has_section('orders')) with check (has_section('orders'));
create policy "orders owner delete" on orders
  for delete to authenticated using (is_owner());
-- (reading stays on "admin read orders": orders or finance section)

-- ----------------------------------------------------------- order_items
-- (a deleted order's lines go through the FK cascade, which RLS doesn't gate)
drop policy if exists "admin manage order items" on order_items;
drop policy if exists "order items staff insert" on order_items;
drop policy if exists "order items staff update" on order_items;
drop policy if exists "order items owner delete" on order_items;

create policy "order items staff insert" on order_items
  for insert to authenticated with check (has_section('orders'));
create policy "order items staff update" on order_items
  for update to authenticated using (has_section('orders')) with check (has_section('orders'));
create policy "order items owner delete" on order_items
  for delete to authenticated using (is_owner());

-- --------------------------------------------------- restock on delete
create or replace function restock_deleted_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- BEFORE delete: the lines are still there to read
  if old.status in ('pending', 'confirmed') then
    update products p
      set stock = p.stock + back.qty
      from (
        select product_id, sum(qty)::int as qty
        from (
          select oi.product_id, oi.quantity as qty
          from order_items oi
          where oi.order_id = old.id and oi.product_id is not null
          union all
          select (c->>'product_id')::uuid, coalesce((c->>'quantity')::int, 0) * oi.quantity
          from order_items oi
          cross join lateral jsonb_array_elements(coalesce(oi.pack_contents, '[]'::jsonb)) c
          where oi.order_id = old.id and oi.product_id is null
            and c ? 'product_id'
        ) lines
        group by product_id
      ) back
      where p.id = back.product_id;
  end if;
  return old;
end;
$$;

drop trigger if exists orders_restock_on_delete on orders;
create trigger orders_restock_on_delete
  before delete on orders
  for each row execute function restock_deleted_order();
