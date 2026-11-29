/**
 * The money logic the storefront DISPLAYS — every function here mirrors a rule
 * place_order enforces server-side (supabase/migrations 0021, 0023, 0033).
 * If one of these changes, change the SQL in the same commit (and vice versa).
 *
 *   bun test
 */
import { describe, expect, test } from "bun:test";
import { packLineTotal, packQuote, sanitizePricing, tierPercent } from "@/lib/packPricing";
import type { PackItem, PackPricing } from "@/lib/packPricing";
import { addToMix, mixPrice, mixSaving, mixTotal, rebalanceMix } from "@/lib/mix";
import type { MixCounts } from "@/lib/mix";
import { cartLineTotal, cartSubtotal } from "@/store/cart";
import type { CartItem } from "@/store/cart";
import { formatPrice } from "@/lib/format";
import { orderErrorKey } from "@/lib/orderErrors";
import { intensityBeans, intensityLevels, mixedIntensities, parseIntensityLevels, printedIntensity } from "@/lib/intensity";
import type { MixSize } from "@/types/db";

const price = (map: Record<string, number>) => (id: string) => map[id];
const item = (product_id: string, quantity: number, p?: number | null): PackItem => ({ product_id, quantity, price: p });

// ------------------------------------------------------------------- packs
describe("packQuote (mirror of pack_quote())", () => {
  test("fixed price — the coffret offers", () => {
    const q = packQuote([item("coffret", 4)], { mode: "fixed", value: 4150, compare: "none", free_shipping: false }, price({ coffret: 1150 }));
    expect(q).toEqual({ base: 4600, list: 4600, unit: 4150, compare: null });
  });

  test("a NULL custom item price falls back to the list price (the 0021 bug)", () => {
    const q = packQuote([item("a", 2, null), item("b", 1)], { mode: "sum" }, price({ a: 500, b: 300 }));
    expect(q?.unit).toBe(1300);
  });

  test("custom item price, amount off, ending and floor", () => {
    // Pack Gourmand: 8 boxes at 380 = 3040, −200 = 2840, ending 90 → 2790, floor 2000
    const pricing: PackPricing = { mode: "amount", value: 200, ending: 90, floor: 2000, compare: "auto" };
    const q = packQuote([item("v", 2, 380), item("c", 2, 380), item("h", 2, 380), item("n", 2, 380)], pricing, price({ v: 900, c: 900, h: 900, n: 900 }));
    expect(q?.unit).toBe(2790);
    expect(q?.compare).toBe(7200);
  });

  test("percent with step and an ending never rounds UP", () => {
    // 7040 × 0.82 = 5772.8 → 5773, step 10 → 5770, ending 90 → 5690 (not 5790)
    const q = packQuote([item("x", 1)], { mode: "percent", value: 18, step: 10, ending: 90 }, price({ x: 7040 }));
    expect(q?.unit).toBe(5690);
  });

  test("percent is capped at 95", () => {
    const q = packQuote([item("x", 1)], { mode: "percent", value: 100 }, price({ x: 1000 }));
    expect(q?.unit).toBe(50);
  });

  test("an inactive / missing product makes the pack unpriceable", () => {
    expect(packQuote([item("gone", 1)], { mode: "sum" }, price({}))).toBeNull();
    expect(packQuote([], { mode: "sum" }, price({}))).toBeNull();
  });

  test("a custom 'was' price lower than the price is not shown", () => {
    const q = packQuote([item("x", 1)], { mode: "fixed", value: 3000, compare: 2500 }, price({ x: 1000 }));
    expect(q?.compare).toBeNull();
  });

  test("quantity tiers apply to the LINE", () => {
    const tiers = { tiers: [{ qty: 2, percent: 5 }, { qty: 3, percent: 10 }] };
    expect(tierPercent(1, tiers)).toBe(0);
    expect(tierPercent(2, tiers)).toBe(5);
    expect(tierPercent(7, tiers)).toBe(10);
    expect(packLineTotal(5690, 2, tiers)).toBe(10811);
  });

  test("sanitizePricing clamps whatever the editor sends", () => {
    const p = sanitizePricing({ mode: "percent", value: 400, step: -3, ending: 250, tiers: [{ qty: 1, percent: 0 }, { qty: 3, percent: 200 }] });
    expect(p.value).toBe(95);
    expect(p.step).toBe(1);
    expect(p.ending).toBe(99);
    expect(p.tiers).toEqual([{ qty: 3, percent: 95 }]);
    expect(sanitizePricing({ mode: "nonsense" as PackPricing["mode"] }).mode).toBe("percent");
  });
});

// --------------------------------------------------------------------- mix
describe("capsule mix (mirror of the mix_id branch of place_order)", () => {
  const SIZES: MixSize[] = [
    { n: 6, price: 2700 },
    { n: 8, price: 3480, highlight: true },
    { n: 10, price: 4200 },
  ];

  test("the price depends only on the total number of boxes", () => {
    expect(mixPrice(SIZES, 6)).toBe(2700);
    expect(mixPrice(SIZES, 8)).toBe(3480);
    expect(mixPrice(SIZES, 10)).toBe(4200);
    expect(mixPrice(SIZES, 7)).toBeNull();
    expect(mixPrice(SIZES, 12)).toBeNull();
  });

  test("savings are measured against the 6-box rate (450 / box)", () => {
    expect(mixSaving(SIZES, SIZES[0])).toBe(0);
    expect(mixSaving(SIZES, SIZES[1])).toBe(120);
    expect(mixSaving(SIZES, SIZES[2])).toBe(300);
  });

  const ORDER = ["vert", "or", "brun", "noir", "vanille"];

  test("'+' fills free room, then borrows from the page's capsule", () => {
    let c: MixCounts = { noir: 6 };
    c = addToMix(c, "vanille", 6, "noir");
    expect(c).toEqual({ noir: 5, vanille: 1 });
    expect(mixTotal(c)).toBe(6);
    // the page's capsule itself can't grow past the size
    expect(addToMix({ noir: 6 }, "noir", 6, "noir")).toEqual({ noir: 6 });
    // nothing left to borrow
    expect(addToMix({ vanille: 6 }, "or", 6, "noir")).toEqual({ vanille: 6 });
  });

  test("changing the size keeps the hand-picked capsules", () => {
    // 5 Noir + 3 Vanille at 8 → 6 boxes: Noir gives back first
    expect(rebalanceMix({ noir: 5, vanille: 3 }, 6, "noir", ORDER)).toEqual({ noir: 3, vanille: 3 });
    // growing tops up the page's capsule
    expect(rebalanceMix({ noir: 3, vanille: 3 }, 10, "noir", ORDER)).toEqual({ noir: 7, vanille: 3 });
    // when the page's capsule is empty, the last picked ones shrink
    expect(mixTotal(rebalanceMix({ noir: 0, vanille: 5, or: 5 }, 6, "noir", ORDER))).toBe(6);
  });
});

// -------------------------------------------------------------------- cart
describe("cart totals", () => {
  const base: Omit<CartItem, "quantity" | "price" | "productId"> = { slug: "x", nameFr: "x", nameAr: "x", imageUrl: null };
  test("a pack line takes its tier discount, a mix line is price × quantity", () => {
    const pack: CartItem = { ...base, productId: "pack:1", packId: "1", price: 5690, quantity: 2, tiers: [{ qty: 2, percent: 5 }] };
    const mix: CartItem = { ...base, productId: "mix:1:a=6", mixId: "1", price: 2700, quantity: 2 };
    expect(cartLineTotal(pack)).toBe(10811);
    expect(cartLineTotal(mix)).toBe(5400);
    expect(cartSubtotal([pack, mix])).toBe(16211);
  });
});

// ----------------------------------------------------------------- display
describe("price formatting", () => {
  test("thin-space thousands, DA, and an LTR isolate so Arabic never reverses it", () => {
    expect(formatPrice(3480)).toBe("⁦3 480 DA⁩");
    expect(formatPrice(4200.5)).toBe("⁦4 200,5 DA⁩");
  });
});

describe("order error messages", () => {
  test("every place_order error maps to an actionable message", () => {
    expect(orderErrorKey("ERR_STOCK: moriva-noir")).toBe("err.stock");
    expect(orderErrorKey("ERR_PRODUCT_UNAVAILABLE: packs only")).toBe("err.productUnavailable");
    expect(orderErrorKey("ERR_PRODUCT_UNAVAILABLE: mix size 7")).toBe("err.productUnavailable");
    expect(orderErrorKey("ERR_RATE_LIMIT: 10m")).toBe("err.rateLimit");
    expect(orderErrorKey("ERR_WILAYA_DISABLED: Illizi")).toBe("err.wilayaDisabled");
    expect(orderErrorKey("ERR_INVALID_INPUT: phone")).toBe("err.invalidInput");
    expect(orderErrorKey("ERR_CART_EMPTY")).toBe("err.cartEmpty");
    expect(orderErrorKey("something else")).toBe("err.generic");
    expect(orderErrorKey(undefined)).toBe("err.generic");
  });
});

describe("intensity printed on the box (0029)", () => {
  test("admin input is parsed, deduplicated and sorted", () => {
    expect(parseIntensityLevels("13")).toEqual([13]);
    expect(parseIntensityLevels("8, 10, 11, 13")).toEqual([8, 10, 11, 13]);
    expect(parseIntensityLevels("13 · 8 · 8")).toEqual([8, 13]);
    expect(parseIntensityLevels("")).toEqual([]);
    expect(parseIntensityLevels("0 25 9")).toEqual([9]);
  });
  test("one number = a single box, several = Mixte, none = no number", () => {
    expect(printedIntensity({ intensity_levels: [13] })).toBe(13);
    expect(mixedIntensities({ intensity_levels: [13, 8] })).toEqual([8, 13]);
    expect(printedIntensity({ intensity_levels: [] })).toBeNull();
    // before 0029 (column absent) the packaging values are the fallback…
    expect(intensityLevels({ slug: "moriva-noir" })).toEqual([13]);
    // …but an emptied field means "none", not the fallback
    expect(intensityLevels({ slug: "moriva-noir", intensity_levels: [] })).toEqual([]);
    expect(intensityBeans({ intensity_levels: [13] })).toBe(5);
    expect(intensityBeans({ intensity_levels: [8] })).toBe(3);
  });
});
