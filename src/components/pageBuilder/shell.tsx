/**
 * The frame every page-builder block is drawn in: the section (tone, padding,
 * width, entrance), headings, the call-to-action button, the price tag and
 * the quantity picker. Shared by blocks.tsx (content) and commerce.tsx
 * (offers, price, order form).
 */

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Minus, Plus } from "lucide-react";

import { useLanguage } from "@/i18n/LanguageProvider";
import { formatPrice } from "@/lib/format";

import { safeUrl } from "@/lib/pageBuilder/defaults";
import type { Block, CtaTarget } from "@/lib/pageBuilder/types";

import { cn } from "@/lib/utils";

import { usePage } from "./context";
import { PAD, SECTION_ID, TONE, WIDTH, useAnim, useHeading, useItemAnim } from "./shellStyle";

import { Reveal, RevealItem } from "./motion";

// ------------------------------------------------------------------ shell

export function Section({ block, children, className }: { block: Block; children: ReactNode; className?: string }) {
  const { theme, dir } = usePage();
  const anim = useAnim(block);
  const image = block.tone === "image" ? safeUrl(block.toneImage) : "";
  return (
    <section
      id={SECTION_ID[block.type]}
      className={cn(
        "relative scroll-mt-24",
        PAD[block.pad],
        TONE[block.tone],
        block.hideOn === "mobile" && "@max-3xl:hidden",
        block.hideOn === "desktop" && "@3xl:hidden",
        block.align === "center" && "text-center",
      )}
      style={image ? { backgroundImage: `linear-gradient(rgb(0 0 0/0.55), rgb(0 0 0/0.55)), url("${image}")` } : undefined}
    >
      <Reveal
        anim={anim}
        dir={dir}
        speed={theme.speed}
        delay={block.delay}
        className={cn("relative z-[2] mx-auto px-5 @3xl:px-8", WIDTH[block.width], block.width === "full" && "px-0 @3xl:px-0", className)}
      >
        {children}
      </Reveal>
    </section>
  );
}

export function H2({ children, className }: { children: ReactNode; className?: string }) {
  const heading = useHeading();
  if (!children) return null;
  return <h2 className={cn(heading, "text-[2.3rem] @3xl:text-6xl", className)}>{children}</h2>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="mb-4 inline-flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-[var(--pb-accent)]">
      <span aria-hidden className="h-px w-8 bg-current" />
      {children}
    </p>
  );
}

export function CtaButton({
  label,
  target,
  variant = "solid",
  className,
}: {
  label: string;
  target: CtaTarget;
  variant?: "solid" | "ghost";
  className?: string;
}) {
  const { go, available } = usePage();
  const { t } = useLanguage();
  if (!label) return null;
  return (
    <motion.button
      type="button"
      whileHover={{ scale: 1.035, y: -2 }}
      whileTap={{ scale: 0.97 }}
      disabled={!available && target !== "top"}
      onClick={() => go(target)}
      className={cn(
        "group relative inline-flex cursor-pointer items-center justify-center gap-3 overflow-hidden rounded-full px-8 py-4 text-sm font-semibold uppercase tracking-[0.16em] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variant === "solid"
          ? "pb-pulse bg-[linear-gradient(120deg,var(--pb-accent),var(--pb-accent2))] text-[var(--pb-bg)] shadow-[0_18px_40px_-14px_color-mix(in_srgb,var(--pb-accent)_80%,transparent)]"
          : "border border-[color-mix(in_srgb,var(--pb-text)_30%,transparent)] hover:border-[var(--pb-accent)]",
        className,
      )}
    >
      {/* light sweep on hover */}
      <span
        aria-hidden
        className="absolute inset-y-0 -start-1/2 w-1/3 -skew-x-12 bg-white/30 opacity-0 transition-all duration-700 group-hover:start-[120%] group-hover:opacity-100"
      />
      <span className="relative">{available || target === "top" ? label : t("product.outOfStock")}</span>
      <ArrowRight size={16} className="relative transition-transform group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" />
    </motion.button>
  );
}

export function PriceTag({ size = "md" }: { size?: "md" | "lg" }) {
  const { unit, compare, lineTotal, qty } = usePage();
  const { t } = useLanguage();
  if (unit === null) return null;
  const save = compare ? Math.round(((compare - unit) / compare) * 100) : 0;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <motion.span
        key={lineTotal ?? unit}
        initial={{ y: 10, opacity: 0.4 }}
        animate={{ y: 0, opacity: 1 }}
        className={cn("font-display tabular-nums", size === "lg" ? "text-6xl @3xl:text-7xl" : "text-4xl")}
      >
        {formatPrice(qty > 1 && lineTotal !== null ? lineTotal : unit)}
      </motion.span>
      {compare && (
        <span className="text-lg text-[var(--pb-muted)] line-through">{formatPrice(qty > 1 ? compare * qty : compare)}</span>
      )}
      {save > 0 && (
        <span className="rounded-full bg-[var(--pb-accent)] px-3 py-1 text-xs font-bold text-[var(--pb-bg)]">
          −{save} % · {t("pb.save")}
        </span>
      )}
    </div>
  );
}

export function QtyPicker() {
  const { qty, setQty, maxQty } = usePage();
  const { t } = useLanguage();
  return (
    <div className="inline-flex items-center gap-4 rounded-full border border-[color-mix(in_srgb,var(--pb-text)_22%,transparent)] px-4 py-2.5">
      <button type="button" aria-label={t("product.decrease")} className="cursor-pointer opacity-70 hover:opacity-100" onClick={() => setQty(Math.max(1, qty - 1))}>
        <Minus size={15} />
      </button>
      <motion.span key={qty} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="w-6 text-center font-display text-lg tabular-nums">
        {qty}
      </motion.span>
      <button type="button" aria-label={t("product.increase")} className="cursor-pointer opacity-70 hover:opacity-100" onClick={() => setQty(Math.min(maxQty, qty + 1))}>
        <Plus size={15} />
      </button>
    </div>
  );
}

export function Stagger({ block, className, children }: { block: Block; className?: string; children: ReactNode }) {
  const { theme, dir } = usePage();
  const itemAnim = useItemAnim(block);
  if (itemAnim === "none") return <div className={className}>{children}</div>;
  return (
    <Reveal anim={itemAnim} dir={dir} speed={theme.speed} stagger className={className}>
      {children}
    </Reveal>
  );
}

export function Item({ block, className, children }: { block: Block; className?: string; children: ReactNode }) {
  const { theme, dir } = usePage();
  return (
    <RevealItem anim={useItemAnim(block)} dir={dir} speed={theme.speed} className={className}>
      {children}
    </RevealItem>
  );
}

