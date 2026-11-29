-- The store's Meta pixel (Nov 29 2026), as an ordinary row of Admin → Pixels.
--
-- It is loaded by <MetaPixelProvider> from this table — never pasted into
-- index.html — so it can be paused, retargeted or replaced from the admin,
-- and it only starts once the visitor accepts marketing cookies.
-- Every page, every event (page view, product view, add to cart, checkout,
-- purchase, lead, search).
--
-- Idempotent: skipped if this pixel id is already in the table.

insert into meta_pixels (label, pixel_id, active, scope, match_values, currency, sort_order, notes)
select 'Pixel principal — Norlyn', '1882848499413911', true, 'all', '{}', 'DZD', 0,
       'Ajouté le 29/11/2026 — toutes les pages, tous les événements.'
where not exists (select 1 from meta_pixels where pixel_id = '1882848499413911');
