-- Pre-launch security audit (Nov 29 2026): a visitor could LIST the
-- product-images bucket — every folder and file name, including photos of
-- draft products — through `storage/v1/object/list`.
--
-- The buckets are public, so a file is served by its URL
-- (/storage/v1/object/public/...) WITHOUT any select policy: listing is the
-- only thing the old "public read store media" policy added for visitors.
-- Replaced by a staff-only read (the admin needs it: removing a file goes
-- through a select under RLS). Photos and videos on the site are unaffected.
--
-- Idempotent.

drop policy if exists "public read store media" on storage.objects;
drop policy if exists "staff read store media" on storage.objects;

create policy "staff read store media" on storage.objects
  for select
  using (bucket_id in ('product-images', 'product-videos') and public.is_admin());
