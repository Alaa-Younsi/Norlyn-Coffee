/**
 * Writes supabase/migrations/0032_capsule_offers.sql — the 8 single capsule
 * boxes (the 4 intensities + the 4 flavours) stop being sold one box at a
 * time. Like the coffrets, each is sold only through three offers:
 *
 *   6 boxes = 2 700 DA (450 / box) · 8 boxes = 3 480 DA (435 / box) ·
 *   10 boxes = 4 200 DA (420 / box) — delivery always charged.
 *
 * Same machinery as the coffrets (0023/0026): `packs_only` on the product
 * (place_order refuses a single box), one pack per offer, and an
 * offers-only personalised page that Product.tsx lifts into the normal
 * page's buy box.
 *
 *   bun scripts/gen-capsule-offers.ts
 */
import { writeFileSync } from "node:fs";
import { createBlock, DEFAULT_THEME } from "../src/lib/pageBuilder/defaults";
import type { Block, BlockDataMap, BlockType, L10n, PageDoc } from "../src/lib/pageBuilder/types";

const t = (fr: string, ar: string, en: string): L10n => ({ fr, ar, en });
const none: L10n = { fr: "", ar: "", en: "" };

function block<K extends BlockType>(type: K, data: Partial<BlockDataMap[K]>, base: Partial<Block> = {}): Block {
  const b = createBlock(type);
  return { ...b, ...base, data: { ...b.data, ...data } } as Block;
}

const PRODUCTS = [
  "moriva-vert",
  "moriva-or",
  "moriva-brun",
  "moriva-noir",
  "moriva-noisette",
  "moriva-vanille",
  "moriva-caramel",
  "moriva-chocolat",
];

const OFFERS = [
  { n: 6, price: 2700, suffix: ["6 boîtes", "6 علب", "6 boxes"], tagline: ["60 capsules", "60 كبسولة", "60 capsules"] },
  { n: 8, price: 3480, suffix: ["8 boîtes", "8 علب", "8 boxes"], tagline: ["80 capsules", "80 كبسولة", "80 capsules"] },
  { n: 10, price: 4200, suffix: ["10 boîtes", "10 علب", "10 boxes"], tagline: ["100 capsules", "100 كبسولة", "100 capsules"] },
] as const;

const packSlug = (product: string, n: number) => `${product}-x${n}`;

const offersBlock = (product: string, withHeader: boolean): Block =>
  block(
    "offers",
    {
      eyebrow: withHeader ? t("Nos offres", "عروضنا", "Our offers") : none,
      title: withHeader ? t("Choisissez votre offre", "اختر عرضك", "Choose your offer") : none,
      subtitle: withHeader
        ? t(
            "À partir de 6 boîtes — livraison partout en Algérie, paiement à la réception.",
            "ابتداءً من 6 علب — توصيل لكل الولايات والدفع عند الاستلام.",
            "From 6 boxes — delivery anywhere in Algeria, pay on arrival.",
          )
        : none,
      items: [
        { slug: packSlug(product, 6), badge: none, note: t("L'essentiel pour commencer", "الأساسي للبداية", "The essentials to start"), highlight: false },
        { slug: packSlug(product, 8), badge: t("Le plus populaire", "الأكثر طلباً", "Most popular"), note: none, highlight: true },
        { slug: packSlug(product, 10), badge: t("Meilleure offre", "أفضل عرض", "Best deal"), note: t("Le meilleur prix par boîte", "أفضل سعر للعلبة", "The best price per box"), highlight: false },
      ],
      preselect: packSlug(product, 8),
      style: withHeader ? "cards" : "list",
      unitLabel: t("boîte", "علبة", "box"),
      showPerUnit: true,
      savings: "first",
      cta: withHeader ? t("Commander cette offre", "اطلب هذا العرض", "Order this offer") : none,
      ctaTarget: "checkout",
    },
    { tone: "none", align: withHeader ? "center" : "start" },
  );

const quiet = { ...DEFAULT_THEME, bgFx: "none" as const, grain: false, cursorGlow: false, scrollProgress: false, stickyBar: false };

/** what the product page shows in its buy box (normal page otherwise) */
const productPage = (product: string): PageDoc => ({ version: 1, theme: quiet, blocks: [offersBlock(product, false)] });

/** /pack/<slug> — reachable from the cart: the same three offers + the order form */
const packPage = (product: string): PageDoc => ({
  version: 1,
  theme: { ...DEFAULT_THEME, stickyBar: true },
  blocks: [
    offersBlock(product, true),
    block("checkout", {
      title: t("Votre commande", "طلبك", "Your order"),
      subtitle: t("Livraison partout en Algérie — payez à la réception.", "توصيل لكل الولايات — ادفع عند الاستلام.", "Delivery all over Algeria — pay on arrival."),
      style: "split",
      showSummary: true,
    }),
  ],
});

const lit = (v: unknown) => `$pb$${JSON.stringify(v)}$pb$::jsonb`;
const PRICING = (price: number) => ({ mode: "fixed", value: price, step: 1, ending: null, floor: 0, compare: "none", tiers: [], free_shipping: false });

let sort = 20;
const packs = PRODUCTS.flatMap((product) =>
  OFFERS.map(
    (o) => `insert into packs (slug, status, name_fr, name_ar, name_en, tagline_fr, tagline_ar, tagline_en, cover_url, items, pricing, max_per_order, featured, sort_order, page)
select '${packSlug(product, o.n)}', 'published',
  p.name_fr || $n$ — ${o.suffix[0]}$n$, p.name_ar || $n$ — ${o.suffix[1]}$n$, coalesce(p.name_en, p.name_fr) || $n$ — ${o.suffix[2]}$n$,
  $n$${o.tagline[0]}$n$, $n$${o.tagline[1]}$n$, $n$${o.tagline[2]}$n$, null,
  jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', ${o.n}, 'price', null)),
  ${lit(PRICING(o.price))}, 10, false, ${sort++}, ${lit(packPage(product))}
from products p where p.slug = '${product}'
on conflict (slug) do nothing;`,
  ),
).join("\n\n");

const pages = PRODUCTS.map(
  (product) => `insert into product_pages (product_id, enabled, mode, page)
select id, true, 'extend', ${lit(productPage(product))} from products where slug = '${product}'
on conflict (product_id) do nothing;`,
).join("\n\n");

const sql = `-- GENERATED by scripts/gen-capsule-offers.ts — edit that file and re-run it, not this one.
--
-- The 8 capsule boxes (Vert, Or, Brun, Noir, Noisette, Vanille, Caramel,
-- Chocolat) are no longer sold one box at a time. Each is sold only through
-- three offers, like the coffrets:
--   6 boxes = 2 700 DA (450 / box)
--   8 boxes = 3 480 DA (435 / box)  — "Le plus populaire", pre-selected
--  10 boxes = 4 200 DA (420 / box)  — "Meilleure offre"
-- Delivery is always charged (free_shipping false).
--
-- packs_only makes place_order refuse a single box (trigger from 0023); the
-- product pages stay the normal ones, with the 3 offers in the buy box.
-- Idempotent: existing packs / pages with these slugs are left as edited.
-- Requires 0023 (packs_only).

update products set packs_only = true
where slug in (${PRODUCTS.map((s) => `'${s}'`).join(", ")});

${packs}

${pages}
`;

writeFileSync(new URL("../supabase/migrations/0032_capsule_offers.sql", import.meta.url), sql);
process.stdout.write(`wrote 0032_capsule_offers.sql (${sql.length} chars)\n`);
