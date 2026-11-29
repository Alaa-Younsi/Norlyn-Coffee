import type { MixSize } from "@/types/db";

/** product id → boxes of it in the mix */
export type MixCounts = Record<string, number>;

export const mixTotal = (counts: MixCounts): number => Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * Keep a mix at exactly `n` boxes. The page's own capsule (`focus`) is the
 * filler: it takes the extra boxes when the size grows, and gives them back
 * first when it shrinks — the capsules the shopper picked by hand are kept.
 */
export function rebalanceMix(counts: MixCounts, n: number, focus: string, order: string[]): MixCounts {
  const next = { ...counts };
  let total = mixTotal(next);
  if (total < n) next[focus] = (next[focus] ?? 0) + (n - total);
  for (const id of [focus, ...order.filter((x) => x !== focus).reverse()]) {
    total = mixTotal(next);
    if (total <= n) break;
    const cut = Math.min(next[id] ?? 0, total - n);
    next[id] = (next[id] ?? 0) - cut;
  }
  return next;
}

/** "+" on a capsule: free room first, else borrow one box from the page's capsule */
export function addToMix(counts: MixCounts, id: string, n: number, focus: string): MixCounts {
  if (mixTotal(counts) < n) return { ...counts, [id]: (counts[id] ?? 0) + 1 };
  if (id !== focus && (counts[focus] ?? 0) > 0) return { ...counts, [focus]: counts[focus] - 1, [id]: (counts[id] ?? 0) + 1 };
  return counts;
}

/**
 * The saving shown on a size: against the SMALLEST size's per-box rate (the
 * entry offer), never an invented "was" price. Mirrors what the page prints;
 * the charged price is always the size's own price, re-read by place_order.
 */
export function mixSaving(sizes: MixSize[], size: MixSize): number {
  const entry = [...sizes].filter((s) => s.n > 0).sort((a, b) => a.n - b.n)[0];
  if (!entry) return 0;
  const was = Math.round((entry.price / entry.n) * size.n);
  return was > size.price ? was - size.price : 0;
}

/** the price of a mix of `boxes` boxes, or null when no size matches (place_order refuses it too) */
export function mixPrice(sizes: MixSize[], boxes: number): number | null {
  return sizes.find((s) => s.n === boxes)?.price ?? null;
}
