-- ECOTRACK delivery integration (supabase/functions/ecotrack).
--
-- A parcel is created at the carrier from the admin ("Envoyer au livreur"),
-- and its tracking number + the carrier's own status are kept on the order.
-- Only the edge function writes these columns (service role); staff read them
-- through the existing orders policies. Nothing here is visible to shoppers.
--
-- Additive and idempotent.

alter table orders add column if not exists carrier           text;
alter table orders add column if not exists tracking          text;
-- ECOTRACK's status slug (prete_a_expedier, en_livraison, livre_non_encaisse…)
alter table orders add column if not exists carrier_status    text;
-- the carrier's latest remark ("Client ne répond pas (2026-11-29 10:12)")
alter table orders add column if not exists carrier_note      text;
-- why the last send failed, shown in the admin until it succeeds
alter table orders add column if not exists carrier_error     text;
alter table orders add column if not exists carrier_sent_at   timestamptz;
alter table orders add column if not exists carrier_synced_at timestamptz;

create unique index if not exists orders_tracking_key on orders (tracking) where tracking is not null;
create index if not exists orders_carrier_sync_idx on orders (carrier_synced_at) where tracking is not null;
