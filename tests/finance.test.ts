/**
 * The finance engine (src/lib/finance.ts): net profit after ads, campaign
 * spend spread over its days, campaign performance, and costing past orders.
 */
import { describe, expect, test } from "bun:test";
import { adFacts, adPerformance, buildSeries, computeTotals, effectiveUnitCost, inRange, spreadAdSpend } from "@/lib/finance";
import type { AdFact, DateRange, SaleFact } from "@/lib/finance";
import type { AdSpend } from "@/types/db";

const sale = (id: string, day: string, subtotal: number, unitCost: number, quantity = 1): SaleFact => ({
  id,
  reference: id,
  day,
  customerName: "x",
  subtotal,
  discount: 0,
  shipping: 450,
  lines: [{ itemKey: "k", itemName: "k", quantity, unitPrice: subtotal / quantity, unitCost }],
});

const campaign: AdFact = { id: "c1", label: "Lancement", platform: "meta", from: "2026-12-01", to: "2026-12-10", amount: 25000 };

describe("campaign spend over its days", () => {
  test("spread evenly, one share per day, nothing lost", () => {
    const days = spreadAdSpend([campaign]);
    expect(days).toHaveLength(10);
    expect(days[0]).toMatchObject({ day: "2026-12-01", amount: 2500 });
    expect(days[9].day).toBe("2026-12-10");
    expect(days.reduce((s, d) => s + d.amount, 0)).toBeCloseTo(25000, 6);
  });

  test("a window takes exactly the share of the days it covers", () => {
    const range: DateRange = { preset: "custom", from: "2026-12-08", to: "2026-12-31" };
    const inside = spreadAdSpend([campaign]).filter((d) => inRange(d.day, range));
    expect(inside.reduce((s, d) => s + d.amount, 0)).toBeCloseTo(7500, 6);
  });

  test("a one-day campaign, and broken dates are ignored", () => {
    expect(spreadAdSpend([{ ...campaign, to: campaign.from }])).toEqual([{ id: "c1:0", day: "2026-12-01", label: "Lancement", amount: 25000 }]);
    expect(spreadAdSpend([{ ...campaign, from: "2026-12-10", to: "2026-12-01" }])).toEqual([]);
  });

  test("rows in USD are counted at the rate paid (amount_dzd)", () => {
    const row = { id: "a", label: "x", platform: "meta", starts_on: "2026-12-01", ends_on: "2026-12-02", amount_dzd: "25000.00" } as unknown as AdSpend;
    expect(adFacts([row])[0]).toEqual({ id: "a", label: "x", platform: "meta", from: "2026-12-01", to: "2026-12-02", amount: 25000 });
  });
});

describe("net profit after ads", () => {
  const sales = [sale("o1", "2026-12-02", 3480, 1920), sale("o2", "2026-12-05", 4150, 2400), sale("o3", "2026-12-20", 2700, 1500)];
  test("revenue − product costs − ads − expenses; ROAS and cost per order", () => {
    const ads = spreadAdSpend([campaign]);
    const expenses = [{ id: "e", day: "2026-12-03", label: "loyer", amount: 1000 }];
    const t = computeTotals(sales, expenses, [], ads);
    expect(t.revenue).toBe(10330);
    expect(t.cogs).toBe(5820);
    expect(t.grossProfit).toBe(4510);
    expect(t.ads).toBeCloseTo(25000, 6);
    expect(t.netProfit).toBeCloseTo(4510 - 1000 - 25000, 6);
    expect(t.roas).toBeCloseTo(10330 / 25000, 6);
    expect(t.costPerOrder).toBeCloseTo(25000 / 3, 6);
    expect(t.netMargin).toBeCloseTo((4510 - 26000) / 10330, 6);
  });
  test("no ads: no ROAS, no cost per order, net = gross − expenses", () => {
    const t = computeTotals(sales, [], []);
    expect(t.ads).toBe(0);
    expect(t.roas).toBeNull();
    expect(t.costPerOrder).toBeNull();
    expect(t.netProfit).toBe(4510);
  });
  test("the chart counts ads as a cost on their own days", () => {
    const range: DateRange = { preset: "custom", from: "2026-12-01", to: "2026-12-03" };
    const s = buildSeries(sales.filter((x) => inRange(x.day, range)), [], range, spreadAdSpend([campaign]).filter((d) => inRange(d.day, range)));
    expect(s.map((p) => p.expenses)).toEqual([2500, 2500, 2500]);
    expect(s[1].profit).toBe(3480 - 1920 - 2500);
  });
});

describe("each campaign against the orders placed during it", () => {
  test("orders, revenue, ROAS, cost per order and profit after the ad", () => {
    const sales = [sale("o1", "2026-12-02", 3480, 1920), sale("o2", "2026-12-10", 4150, 2400), sale("o3", "2026-12-11", 2700, 1500)];
    const [row] = adPerformance([campaign], sales);
    expect(row.orders).toBe(2);
    expect(row.revenue).toBe(7630);
    expect(row.grossProfit).toBe(3310);
    expect(row.netAfterAds).toBe(3310 - 25000);
    expect(row.roas).toBeCloseTo(7630 / 25000, 6);
    expect(row.costPerOrder).toBe(12500);
  });
  test("a campaign with no orders yet", () => {
    const [row] = adPerformance([campaign], []);
    expect(row.orders).toBe(0);
    expect(row.costPerOrder).toBeNull();
    expect(row.netAfterAds).toBe(-25000);
  });
});

describe("costing an order line", () => {
  const costs: Record<string, number> = { noir: 320, vanille: 300, coffret: 900 };
  const costOf = (id: string) => costs[id] ?? 0;
  test("the cost snapshotted when the order was placed wins", () => {
    expect(effectiveUnitCost({ productId: "noir", quantity: 1, unitCost: 250 }, costOf)).toBe(250);
  });
  test("orders placed before any cost was entered use today's costs", () => {
    expect(effectiveUnitCost({ productId: "noir", quantity: 2, unitCost: 0 }, costOf)).toBe(320);
    // a mix of 3 Noir + 3 Vanille
    expect(
      effectiveUnitCost({ productId: null, quantity: 1, unitCost: 0, contents: [{ product_id: "noir", quantity: 3 }, { product_id: "vanille", quantity: 3 }] }, costOf),
    ).toBe(1860);
    // a coffret ×4 offer
    expect(effectiveUnitCost({ productId: null, quantity: 1, unitCost: 0, contents: [{ product_id: "coffret", quantity: 4 }] }, costOf)).toBe(3600);
    // nothing known at all
    expect(effectiveUnitCost({ productId: null, quantity: 1, unitCost: 0 }, costOf)).toBe(0);
  });
});
