-- Every product back on the normal product page (owner's request, Nov 29 2026).
--
-- Removes the two demo personalised pages seeded by 0022: Moriva Noir (which
-- REPLACED the normal page with a sales page) and Moriva Or (which added
-- sections below it).
--
-- Kept on purpose: the two coffrets' rows (coffret-mixte-intensites,
-- coffret-mixte-saveurs). Their pages are already the normal one — the row
-- only holds the offers picker that Product.tsx shows in the buy box
-- (ribbons, notes, the pre-selected offer). Deleting them would keep the
-- 3 / 4 / 5 offers but lose those labels.
--
-- Re-runnable. A page can still be built again from Admin → Pages produit.

delete from product_pages pp
using products p
where p.id = pp.product_id
  and p.slug in ('moriva-noir', 'moriva-or');
