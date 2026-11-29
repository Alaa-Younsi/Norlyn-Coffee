-- The intensity printed on each box, editable in Admin → Produits.
--
-- Until now the shop read it from code (src/lib/intensity.ts): Vert 8, Or 10,
-- Brun 11, Noir 13, and the Coffret Mixte's 8 · 10 · 11 · 13. Now it is a
-- product field: one number for a single box, several for an assortment
-- (shown as "Mixte 8 · 10 · 11 · 13"), empty for a box that prints none.
--
-- Seeded with exactly what the shop shows today, so running this changes
-- nothing on screen. Idempotent: a value already set is never overwritten.

alter table products add column if not exists intensity_levels int[] not null default '{}';

alter table products drop constraint if exists products_intensity_levels_range;
alter table products add constraint products_intensity_levels_range
  check (1 <= all (intensity_levels) and 20 >= all (intensity_levels) and coalesce(array_length(intensity_levels, 1), 0) <= 8);

update products p
set intensity_levels = v.levels
from (values
  ('moriva-vert',               array[8]),
  ('moriva-or',                 array[10]),
  ('moriva-brun',               array[11]),
  ('moriva-noir',               array[13]),
  ('coffret-mixte-intensites',  array[8, 10, 11, 13])
) as v(slug, levels)
where p.slug = v.slug and p.intensity_levels = '{}';
