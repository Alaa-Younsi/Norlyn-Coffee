-- Pre-launch audit (Nov 29 2026): the "4 coffrets" offer of both coffrets said
-- "60 capsules à partager… ou pas" — 4 coffrets × 20 capsules is 80.
-- Fixes the note in the live offer pickers (product buy boxes and the offers'
-- own pages); the generators (scripts/gen-coffret-*.ts) already write 80.
-- Text-only, idempotent.

update product_pages
set page = replace(replace(replace(page::text,
  '60 capsules à partager', '80 capsules à partager'),
  '60 كبسولة للمشاركة', '80 كبسولة للمشاركة'),
  '60 capsules to share', '80 capsules to share')::jsonb
where page::text like '%60 capsules à partager%'
   or page::text like '%60 كبسولة للمشاركة%'
   or page::text like '%60 capsules to share%';

update packs
set page = replace(replace(replace(page::text,
  '60 capsules à partager', '80 capsules à partager'),
  '60 كبسولة للمشاركة', '80 كبسولة للمشاركة'),
  '60 capsules to share', '80 capsules to share')::jsonb
where page::text like '%60 capsules à partager%'
   or page::text like '%60 كبسولة للمشاركة%'
   or page::text like '%60 capsules to share%';
