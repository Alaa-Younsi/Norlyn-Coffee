import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Minus, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CheckoutForm } from "@/components/checkout/CheckoutForm";
import type { CheckoutLine } from "@/components/checkout/CheckoutForm";
import { usePixel } from "@/components/MetaPixelProvider";
import { useLanguage } from "@/i18n/LanguageProvider";
import { formatPrice } from "@/lib/format";
import { intensityLevels } from "@/lib/intensity";
import { pickLang } from "@/lib/localized";
import { dbSize } from "@/lib/media";
import { cn } from "@/lib/utils";
import { useCart } from "@/store/cart";
import type { MixOffer, MixSize, Product } from "@/types/db";

type Counts = Record<string, number>;
type Text = { fr?: string; ar?: string; en?: string } | null | undefined;

const sum = (c: Counts) => Object.values(c).reduce((a, b) => a + b, 0);

/**
 * keep the mix at exactly `n` boxes. The page's own capsule is the filler:
 * it takes the extra boxes when the size grows, and gives them back first
 * when it shrinks — the capsules the shopper picked by hand are kept.
 */
function rebalance(counts: Counts, n: number, focus: string, order: string[]): Counts {
  const next = { ...counts };
  let total = sum(next);
  if (total < n) next[focus] = (next[focus] ?? 0) + (n - total);
  for (const id of [focus, ...order.filter((x) => x !== focus).reverse()]) {
    total = sum(next);
    if (total <= n) break;
    const cut = Math.min(next[id] ?? 0, total - n);
    next[id] = (next[id] ?? 0) - cut;
  }
  return next;
}

/**
 * The capsule mix (0033): pick a size (6 / 8 / 10 boxes), then fill it with
 * any capsules. The price depends only on the total; place_order re-checks
 * the products, the total and the price — nothing here is trusted.
 */
export function MixBuilder({ mix, catalogue, focus }: { mix: MixOffer; catalogue: Product[]; focus: Product }) {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const pixel = usePixel();
  const addItem = useCart((s) => s.addItem);

  const sizes = useMemo(() => [...(mix.sizes ?? [])].filter((s) => s.n > 0).sort((a, b) => a.n - b.n), [mix.sizes]);
  const products = useMemo(() => {
    const byId = new Map(catalogue.map((p) => [p.id, p]));
    return mix.product_ids.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p && p.status === "active"));
  }, [catalogue, mix.product_ids]);
  const order = products.map((p) => p.id);

  const initialSize = (sizes.find((s) => s.highlight) ?? sizes[0])?.n ?? 0;
  const [n, setN] = useState(initialSize);
  const [counts, setCounts] = useState<Counts>(() => ({ [focus.id]: initialSize }));
  const [added, setAdded] = useState(false);

  const total = sum(counts);
  const complete = total === n && n > 0;
  const size: MixSize | undefined = sizes.find((s) => s.n === n);
  const rate = sizes[0] ? sizes[0].price / sizes[0].n : 0;
  const tx = (text: Text) => pickLang(lang, text?.fr ?? "", text?.ar ?? "", text?.en ?? null);

  const chooseSize = (next: number) => {
    setN(next);
    setCounts((c) => rebalance(c, next, focus.id, order));
  };

  const plus = (id: string) =>
    setCounts((c) => {
      if (sum(c) < n) return { ...c, [id]: (c[id] ?? 0) + 1 };
      // full: borrow a box from the page's own capsule, so the mix stays complete
      if (id !== focus.id && (c[focus.id] ?? 0) > 0) return { ...c, [focus.id]: c[focus.id] - 1, [id]: (c[id] ?? 0) + 1 };
      return c;
    });
  const minus = (id: string) => setCounts((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) - 1) }));

  const chosen = products.filter((p) => (counts[p.id] ?? 0) > 0);
  const contentsKey = chosen.map((p) => `${p.id}=${counts[p.id]}`).sort().join(",");
  const lineName = (l: "fr" | "ar" | "en") =>
    `${pickLang(l, mix.name_fr, mix.name_ar ?? mix.name_fr, mix.name_en)} — ${n} ${l === "ar" ? "علب" : l === "en" ? "boxes" : "boîtes"}`;

  const lines: CheckoutLine[] =
    complete && size
      ? [
          {
            product_id: `mix:${mix.id}:${contentsKey}`,
            mix_id: mix.id,
            mix_items: chosen.map((p) => ({ product_id: p.id, quantity: counts[p.id] })),
            quantity: 1,
            price: size.price,
            name: lineName("fr"),
            free_shipping: mix.free_shipping,
          },
        ]
      : [];

  const addToCart = () => {
    if (!complete || !size) return;
    addItem(
      {
        productId: `mix:${mix.id}:${contentsKey}`,
        slug: focus.slug,
        nameFr: lineName("fr"),
        nameAr: lineName("ar"),
        nameEn: lineName("en"),
        price: size.price,
        imageUrl: focus.product_images?.[0]?.url ?? null,
        freeShipping: mix.free_shipping,
        maxQty: mix.max_per_order,
        mixId: mix.id,
        mixItems: chosen.map((p) => ({
          productId: p.id,
          quantity: counts[p.id],
          nameFr: p.name_fr,
          nameAr: p.name_ar,
          nameEn: p.name_en,
        })),
      },
      1,
    );
    pixel.track("add_to_cart", {
      content_ids: chosen.map((p) => p.id),
      content_name: lineName("fr"),
      value: size.price,
      num_items: n,
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  };

  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-display text-2xl">{t("mix.title")}</h2>
        <p className="mt-1.5 text-sm text-muted">{t("mix.sub")}</p>
      </div>

      {/* 1. the size */}
      <div>
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted">{t("mix.step1")}</p>
        <div role="radiogroup" aria-label={t("mix.step1")} className="grid grid-cols-3 gap-2.5">
          {sizes.map((s) => {
            const active = s.n === n;
            const was = Math.round(rate * s.n);
            const saving = was > s.price ? was - s.price : 0;
            const badge = tx(s.badge);
            return (
              <button
                key={s.n}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => chooseSize(s.n)}
                className={cn(
                  "relative flex cursor-pointer flex-col items-center rounded-2xl border px-2 pb-3 pt-7 text-center transition-colors sm:pt-6",
                  active ? "border-brand bg-brand/10" : "border-line bg-panel/60 hover:border-ink/30",
                )}
              >
                {badge && (
                  // stays INSIDE its own card's width: three cards on a phone are
                  // ~100 px each, and a one-line ribbon ran into the next one
                  <span className="absolute -top-3 left-1/2 w-[92%] -translate-x-1/2 rounded-full bg-brand px-1.5 py-1 text-[8.5px] font-bold uppercase leading-[1.15] tracking-[0.05em] text-cream sm:w-auto sm:whitespace-nowrap sm:px-2.5 sm:py-0.5 sm:text-[9px] sm:tracking-[0.12em]">
                    {badge}
                  </span>
                )}
                <span className="font-display text-3xl leading-none text-brand tabular-nums">{s.n}</span>
                <span className="mt-0.5 text-[11px] text-muted">{t("mix.boxes")}</span>
                <span className="mt-2 font-display text-lg tabular-nums">{formatPrice(s.price)}</span>
                <span className="text-[11px] text-muted tabular-nums" dir="ltr">
                  {formatPrice(Math.round(s.price / s.n))} {t("pb.perUnit").replace("{unit}", t("mix.box"))}
                </span>
                {saving > 0 && (
                  <span className="mt-1.5 text-[10px] font-semibold text-brand">
                    {t("pb.saveAmount").replace("{amount}", formatPrice(saving))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. the capsules */}
      <div>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted">{t("mix.step2")}</p>
          <p className={cn("text-sm font-semibold tabular-nums", complete ? "text-brand" : "text-ink")} aria-live="polite">
            {t("mix.progress").replace("{count}", String(total)).replace("{n}", String(n))}
          </p>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-line">
          <motion.div
            className="h-full rounded-full bg-brand"
            animate={{ width: `${n ? Math.min(100, (total / n) * 100) : 0}%` }}
            transition={{ type: "spring", stiffness: 220, damping: 30 }}
          />
        </div>
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-panel/60">
          {products.map((p) => {
            const count = counts[p.id] ?? 0;
            const levels = intensityLevels(p);
            const canPlus = total < n || (p.id !== focus.id && (counts[focus.id] ?? 0) > 0);
            return (
              <li key={p.id} className={cn("flex items-center gap-3 px-3 py-2.5", count > 0 && "bg-brand/5")}>
                <img
                  src={dbSize(p.product_images?.[0]?.url, "sm")}
                  alt=""
                  width={40}
                  height={40}
                  loading="lazy"
                  decoding="async"
                  className="h-10 w-10 shrink-0 object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{pickLang(lang, p.name_fr, p.name_ar, p.name_en)}</span>
                  {levels.length === 1 && (
                    <span className="block text-[11px] text-muted">
                      {t("variants.intensity")} {levels[0]}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => minus(p.id)}
                    disabled={count === 0}
                    aria-label={`${t("product.decrease")} — ${p.name_fr}`}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Minus size={14} />
                  </button>
                  <motion.span
                    key={count}
                    initial={{ scale: 1.35 }}
                    animate={{ scale: 1 }}
                    className={cn("w-5 text-center font-display text-lg tabular-nums", count === 0 && "text-muted")}
                  >
                    {count}
                  </motion.span>
                  <button
                    type="button"
                    onClick={() => plus(p.id)}
                    disabled={!canPlus}
                    aria-label={`${t("product.increase")} — ${p.name_fr}`}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line text-muted transition-colors hover:border-brand hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Plus size={14} />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-muted">{t("mix.hint")}</p>
      </div>

      {/* 3. order */}
      <AnimatePresence mode="wait" initial={false}>
        {complete && size ? (
          <motion.div key="go" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-6">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-brand/40 bg-brand/5 px-4 py-3">
              <span className="text-sm">
                <span className="block font-semibold">{lineName(lang)}</span>
                <span className="block text-xs text-muted">
                  {chosen.map((p) => `${pickLang(lang, p.name_fr, p.name_ar, p.name_en)} ×${counts[p.id]}`).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 font-display text-2xl tabular-nums">{formatPrice(size.price)}</span>
            </div>
            <Button onClick={addToCart} variant={added ? "outline" : "gold"} size="lg" className="w-full gap-3">
              {added ? (
                <>
                  <Check size={17} />
                  {t("product.added")}
                </>
              ) : (
                <>
                  <ShoppingBag size={17} />
                  {t("product.addToCart")}
                </>
              )}
            </Button>
            <div className="rounded-[2rem] border border-line bg-panel/60 p-6 sm:p-8">
              <h3 className="font-display text-2xl">{t("product.orderNow")}</h3>
              <p className="mb-6 mt-1.5 text-sm text-muted">{t("product.orderNowSub")}</p>
              <CheckoutForm
                compact
                intent="focus"
                intentKey={`mix-${focus.id}`}
                lines={lines}
                onSuccess={(orderNumber) => navigate(`/order/${orderNumber}`)}
              />
            </div>
          </motion.div>
        ) : (
          <motion.p
            key="wait"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="rounded-2xl border border-dashed border-line px-4 py-3 text-center text-sm text-muted"
          >
            {t("mix.remaining").replace("{k}", String(Math.max(0, n - total)))}
          </motion.p>
        )}
      </AnimatePresence>
    </section>
  );
}
