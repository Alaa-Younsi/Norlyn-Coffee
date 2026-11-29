/**
 * Writes supabase/migrations/0030_coffret_mixte_saveurs.sql — the Coffret
 * Mixte Saveurs: the same box, price, offers and rules as the Coffret Mixte
 * Intensités (0023/0026), filled with the four FLAVOURS instead of the four
 * intensities — Caramel, Moka Noisette, Vanille, Chocolat Noisette (as printed
 * on the box: "4 nouveaux parfums"), 5 of each, 20 capsules, 120 g.
 *
 *   bun scripts/gen-coffret-saveurs.ts
 */
import { writeFileSync } from "node:fs";
import { createBlock, DEFAULT_THEME, THEME_PRESETS } from "../src/lib/pageBuilder/defaults";
import type { Block, BlockDataMap, BlockType, L10n, PageDoc } from "../src/lib/pageBuilder/types";

const t = (fr: string, ar: string, en: string): L10n => ({ fr, ar, en });
const img = (url: string) => ({ kind: "image" as const, url });
const none: L10n = { fr: "", ar: "", en: "" };

function block<K extends BlockType>(type: K, data: Partial<BlockDataMap[K]>, base: Partial<Block> = {}): Block {
  const b = createBlock(type);
  return { ...b, ...base, data: { ...b.data, ...data } } as Block;
}

const FRONT = "/images/life/coffret-saveurs-front-lg.webp";
const BACK = "/images/life/coffret-saveurs-back-lg.webp";
const SLUG = "coffret-mixte-saveurs";
const OFFERS = ["coffret-saveurs-x3", "coffret-saveurs-x4", "coffret-saveurs-x5"] as const;

// ------------------------------------------------- the offers' sales page
const page: PageDoc = {
  version: 1,
  theme: { ...DEFAULT_THEME, preset: "noir-gold", ...THEME_PRESETS["noir-gold"], bgFx: "orbs", anim: "fade-up", radius: 26, stickyBar: true },
  blocks: [
    block(
      "hero",
      {
        layout: "split",
        media: [img(FRONT)],
        mediaFx: "tilt",
        eyebrow: t("Coffret Mixte Saveurs", "علبة النكهات المشكّلة", "Mixed Flavours Box"),
        title: t("Les 4 parfums, un seul coffret", "النكهات الأربع في علبة واحدة", "All 4 flavours, one box"),
        subtitle: t(
          "20 capsules : 5 Caramel, 5 Moka Noisette, 5 Vanille et 5 Chocolat Noisette. Gourmand, sans sucre ajouté.",
          "20 كبسولة: 5 كراميل، 5 موكا بالبندق، 5 فانيليا و5 شوكولاتة بالبندق. شهية وبدون سكر مضاف.",
          "20 capsules: 5 Caramel, 5 Mocha Hazelnut, 5 Vanilla and 5 Chocolate Hazelnut. Indulgent, no added sugar.",
        ),
        badge: t("Dès 3 coffrets", "ابتداءً من 3 علب", "From 3 boxes"),
        titleFx: "shimmer",
        showPrice: false,
        cta: t("Choisir mon offre", "اختر عرضي", "Choose my offer"),
        ctaTarget: "offers",
        cta2: none,
      },
      { align: "start" },
    ),
    block(
      "marquee",
      {
        items: [
          t("20 capsules", "20 كبسولة", "20 capsules"),
          t("4 parfums", "4 نكهات", "4 flavours"),
          t("Dosage 6 g", "جرعة 6 غ", "6 g dose"),
          t("0 % sucre ajouté", "0٪ سكر مضاف", "0% added sugar"),
          t("Paiement à la livraison", "الدفع عند الاستلام", "Pay on delivery"),
        ],
        style: "solid",
        size: "md",
        separator: "bean",
        skew: true,
      },
      { tone: "accent" },
    ),
    block(
      "offers",
      {
        eyebrow: t("Nos offres", "عروضنا", "Our offers"),
        title: t("Choisissez votre coffret", "اختر علبتك", "Choose your box"),
        subtitle: t(
          "À partir de 3 coffrets — livraison partout en Algérie, paiement à la réception.",
          "ابتداءً من 3 علب — توصيل لكل الولايات والدفع عند الاستلام.",
          "From 3 boxes — delivery anywhere in Algeria, pay on arrival.",
        ),
        items: [
          { slug: OFFERS[0], badge: none, note: t("L'essentiel pour commencer", "الأساسي للبداية", "The essentials to start"), highlight: false },
          { slug: OFFERS[1], badge: t("Le plus populaire", "الأكثر طلباً", "Most popular"), note: t("60 capsules à partager… ou pas", "60 كبسولة للمشاركة… أو لا", "60 capsules to share… or not"), highlight: true },
          { slug: OFFERS[2], badge: t("Meilleure offre", "أفضل عرض", "Best deal"), note: t("Le meilleur prix par coffret", "أفضل سعر للعلبة", "The best price per box"), highlight: false },
        ],
        preselect: OFFERS[1],
        style: "cards",
        unitLabel: t("coffret", "علبة", "box"),
        showPerUnit: true,
        savings: "first",
        cta: t("Commander cette offre", "اطلب هذا العرض", "Order this offer"),
        ctaTarget: "checkout",
      },
      { tone: "gradient", width: "wide" },
    ),
    block("features", {
      title: t("Ce qu'il y a dans le coffret", "ماذا يوجد في العلبة", "What's in the box"),
      subtitle: t("5 capsules de chaque parfum, toutes dosées à 6 g.", "5 كبسولات من كل نكهة، كلها بجرعة 6 غ.", "5 capsules of each flavour, every one dosed at 6 g."),
      style: "cards",
      columns: 4,
      items: [
        { icon: "heart", title: t("5 × Caramel", "5 × كراميل", "5 × Caramel"), text: t("Caramel fondant et café serré.", "كراميل ذائب وقهوة مركّزة.", "Melting caramel and a short espresso.") },
        { icon: "coffee", title: t("5 × Moka Noisette", "5 × موكا بالبندق", "5 × Mocha Hazelnut"), text: t("Le moka, relevé de noisette.", "الموكا مع لمسة بندق.", "Mocha with a touch of hazelnut.") },
        { icon: "sparkles", title: t("5 × Vanille", "5 × فانيليا", "5 × Vanilla"), text: t("Doux et rond, parfumé à la vanille.", "ناعم وغني بعطر الفانيليا.", "Smooth and round, scented with vanilla.") },
        { icon: "gift", title: t("5 × Chocolat Noisette", "5 × شوكولاتة بالبندق", "5 × Chocolate Hazelnut"), text: t("Cacao et noisette, le plus gourmand.", "كاكاو وبندق، الأكثر شهية.", "Cocoa and hazelnut, the most indulgent.") },
      ],
    }),
    block(
      "stats",
      {
        title: none,
        style: "rings",
        items: [
          { value: 20, label: t("capsules par coffret", "كبسولة في العلبة", "capsules per box") },
          { value: 4, label: t("parfums", "نكهات", "flavours") },
          { value: 6, suffix: " g", label: t("de café par capsule", "من القهوة في كل كبسولة", "of coffee per capsule") },
          { value: 0, suffix: " %", label: t("sucre ajouté", "سكر مضاف", "added sugar") },
        ],
      },
      { tone: "surface", pad: "md" },
    ),
    block("features", {
      title: t("La qualité Moriva", "جودة موريفا", "Moriva quality"),
      style: "list",
      columns: 2,
      items: [
        { icon: "droplet", title: t("Espresso aromatisé", "إسبريسو بنكهة", "Flavoured espresso"), text: t("0 % sucre ajouté.", "0٪ سكر مضاف.", "0% added sugar.") },
        { icon: "shield", title: t("Aluminium alimentaire pur", "ألمنيوم غذائي خالص", "Pure food-grade aluminium"), text: t("0 % produit chimique.", "0٪ مواد كيميائية.", "0% chemicals.") },
        { icon: "award", title: t("Fabriqué en Algérie", "صُنع في الجزائر", "Made in Algeria"), text: t("Par des experts certifiés.", "على يد خبراء معتمدين.", "By certified experts.") },
        { icon: "coffee", title: t("Compatible Nespresso®", "متوافقة مع نسبريسو®", "Nespresso®-compatible"), text: t("Dans votre machine habituelle.", "في آلتك المعتادة.", "In the machine you already have.") },
      ],
    }),
    block(
      "gallery",
      {
        title: t("Le coffret", "العلبة", "The box"),
        layout: "mosaic",
        hover: "zoom",
        items: [img(FRONT), img(BACK), img("/images/life/espresso-glass-lg.webp")],
      },
      { width: "wide" },
    ),
    block("faq", {
      title: t("Questions fréquentes", "أسئلة شائعة", "Questions"),
      items: [
        {
          q: t("Que contient un coffret ?", "ماذا تحتوي العلبة؟", "What's in one box?"),
          a: t(
            "20 capsules : 5 Caramel, 5 Moka Noisette, 5 Vanille et 5 Chocolat Noisette, toutes dosées à 6 g (120 g net).",
            "20 كبسولة: 5 كراميل، 5 موكا بالبندق، 5 فانيليا و5 شوكولاتة بالبندق، كلها بجرعة 6 غ (الوزن الصافي 120 غ).",
            "20 capsules: 5 Caramel, 5 Mocha Hazelnut, 5 Vanilla and 5 Chocolate Hazelnut, all dosed at 6 g (120 g net).",
          ),
        },
        {
          q: t("Puis-je commander un seul coffret ?", "هل يمكنني طلب علبة واحدة؟", "Can I order a single box?"),
          a: t(
            "Le coffret se commande à partir de 3 : choisissez l'offre 3, 4 ou 5 coffrets ci-dessus.",
            "تُطلب العلبة ابتداءً من 3: اختر عرض 3 أو 4 أو 5 علب أعلاه.",
            "The box is sold from 3: pick the 3, 4 or 5-box offer above.",
          ),
        },
        {
          q: t("La livraison est-elle payante ?", "هل التوصيل مدفوع؟", "Is delivery charged?"),
          a: t(
            "Oui : les frais dépendent de votre wilaya et du mode de livraison, et s'affichent avant de confirmer la commande.",
            "نعم: تختلف الرسوم حسب ولايتك وطريقة التوصيل، وتظهر قبل تأكيد الطلب.",
            "Yes: the fee depends on your wilaya and delivery method, and is shown before you confirm the order.",
          ),
        },
        {
          q: t("Comment je paie ?", "كيف أدفع؟", "How do I pay?"),
          a: t("À la livraison, en espèces.", "عند الاستلام، نقداً.", "On delivery, in cash."),
        },
      ],
    }),
    block("checkout", {
      title: t("Votre commande", "طلبك", "Your order"),
      subtitle: t("Livraison partout en Algérie — payez à la réception.", "توصيل لكل الولايات — ادفع عند الاستلام.", "Delivery all over Algeria — pay on arrival."),
      style: "split",
      showSummary: true,
    }),
  ],
};

// the product page is the normal one; its personalised page only carries the
// offers picker, which Product.tsx lifts into the buy box (as for the Mixte)
const productPage: PageDoc = {
  version: 1,
  theme: { ...DEFAULT_THEME, bgFx: "none", grain: false, cursorGlow: false, scrollProgress: false, stickyBar: false },
  blocks: page.blocks.filter((b) => b.type === "offers").map((b) => ({ ...b, tone: "none" as const })),
};

// ------------------------------------------------------------------- SQL
const lit = (v: unknown) => `$pb$${JSON.stringify(v)}$pb$::jsonb`;
const arr = (xs: string[]) => `array[${xs.map((x) => `$n$${x}$n$`).join(", ")}]`;
const PRICING = (price: number) => ({ mode: "fixed", value: price, step: 1, ending: null, floor: 0, compare: "none", tiers: [], free_shipping: false });

const offer = (slug: string, n: number, price: number, names: [string, string, string], taglines: [string, string, string], sort: number) =>
  `insert into packs (slug, status, name_fr, name_ar, name_en, tagline_fr, tagline_ar, tagline_en, cover_url, items, pricing, max_per_order, featured, sort_order, page)
select '${slug}', 'published', $n$${names[0]}$n$, $n$${names[1]}$n$, $n$${names[2]}$n$,
  $n$${taglines[0]}$n$, $n$${taglines[1]}$n$, $n$${taglines[2]}$n$, '${FRONT}',
  jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', ${n}, 'price', null)),
  ${lit(PRICING(price))},
  10, false, ${sort}, ${lit(page)}
from products p where p.slug = '${SLUG}'
on conflict (slug) do nothing;`;

const sql = `-- GENERATED by scripts/gen-coffret-saveurs.ts — edit that file and re-run it, not this one.
--
-- The Coffret Mixte Saveurs: the same box as the Coffret Mixte Intensités,
-- filled with the four flavours printed on it — Caramel, Moka Noisette,
-- Vanille, Chocolat Noisette — 5 of each, 20 capsules, 120 g. Same rules:
-- 1 005 DA list price, sold from 3 only (packs_only), offers 3 = 3 300 DA,
-- 4 = 4 150 DA, 5 = 5 000 DA, delivery charged at the wilaya's price.
--
-- Idempotent and non-destructive: an existing product / pack / page with the
-- same slug is left as the client edited it.
-- Requires 0023 (packs_only) and 0029 (intensity_levels, left empty: a
-- flavour box prints no intensity).

insert into products
  (slug, name_fr, name_ar, name_en, description_fr, description_ar, description_en,
   details_fr, details_ar, details_en,
   price, category_id, stock, intensity, dosage, accent_color, featured, status, packs_only)
values (
  '${SLUG}',
  $n$Coffret Mixte Saveurs$n$, $n$علبة النكهات المشكّلة$n$, $n$Mixed Flavours Box$n$,
  $n$Les quatre parfums Moriva réunis dans un coffret : 5 Caramel, 5 Moka Noisette, 5 Vanille et 5 Chocolat Noisette. Vingt capsules gourmandes, sans sucre ajouté, pour varier les plaisirs.$n$,
  $n$نكهات موريفا الأربع في علبة واحدة: 5 كراميل، 5 موكا بالبندق، 5 فانيليا و5 شوكولاتة بالبندق. عشرون كبسولة شهية بدون سكر مضاف لتنويع المتعة.$n$,
  $n$All four Moriva flavours in one box: 5 Caramel, 5 Mocha Hazelnut, 5 Vanilla and 5 Chocolate Hazelnut. Twenty indulgent capsules, no added sugar, to vary the pleasure.$n$,
  ${arr([
    "Espresso aromatisé, 0 % sucre ajouté",
    "Capsule en aluminium alimentaire pur, 0 % produit chimique",
    "Fabriquée en Algérie par des experts certifiés",
    "Coffret de 20 capsules — 5 de chaque parfum (Caramel, Moka Noisette, Vanille, Chocolat Noisette)",
    "Compatible Nespresso®",
  ])},
  ${arr([
    "إسبريسو بنكهة، 0٪ سكر مضاف",
    "كبسولة من ألمنيوم غذائي خالص، 0٪ مواد كيميائية",
    "مصنوعة في الجزائر على يد خبراء معتمدين",
    "علبة من 20 كبسولة — 5 من كل نكهة (كراميل، موكا بالبندق، فانيليا، شوكولاتة بالبندق)",
    "متوافقة مع نسبريسو®",
  ])},
  ${arr([
    "Flavoured espresso, 0 % added sugar",
    "Pure food-grade aluminium capsule, 0 % chemicals",
    "Made in Algeria by certified experts",
    "Box of 20 capsules — 5 of each flavour (Caramel, Mocha Hazelnut, Vanilla, Chocolate Hazelnut)",
    "Nespresso®-compatible",
  ])},
  1005, (select id from categories where slug = 'capsules-aromatisees'), 100,
  null, '6,0 g', '#C2541E', true, 'active', true
)
on conflict (slug) do nothing;

insert into product_images (product_id, url, alt, sort_order)
select p.id, v.url, v.alt, v.o
from products p,
  (values ('${FRONT}', $n$Coffret Mixte Saveurs Moriva — face$n$, 0),
          ('${BACK}', $n$Coffret Mixte Saveurs Moriva — dos$n$, 1)) as v(url, alt, o)
where p.slug = '${SLUG}'
  and not exists (select 1 from product_images i where i.product_id = p.id);

-- ---------------------------------------------------------------- offers
${offer(OFFERS[0], 3, 3300, ["Coffret Saveurs — 3 coffrets", "علبة النكهات — 3 علب", "Flavours Box — 3 boxes"], ["60 capsules au total", "60 كبسولة في المجموع", "60 capsules in all"], 13)}

${offer(OFFERS[1], 4, 4150, ["Coffret Saveurs — 4 coffrets", "علبة النكهات — 4 علب", "Flavours Box — 4 boxes"], ["80 capsules au total", "80 كبسولة في المجموع", "80 capsules in all"], 14)}

${offer(OFFERS[2], 5, 5000, ["Coffret Saveurs — 5 coffrets", "علبة النكهات — 5 علب", "Flavours Box — 5 boxes"], ["100 capsules au total", "100 كبسولة في المجموع", "100 capsules in all"], 15)}

-- ----------------------------------- product page (offers in the buy box)
insert into product_pages (product_id, enabled, mode, page)
select id, true, 'extend', ${lit(productPage)} from products where slug = '${SLUG}'
on conflict (product_id) do nothing;
`;

writeFileSync(new URL("../supabase/migrations/0030_coffret_mixte_saveurs.sql", import.meta.url), sql);
process.stdout.write(`wrote 0030_coffret_mixte_saveurs.sql (${sql.length} chars)\n`);
