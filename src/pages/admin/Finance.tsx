import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Price } from "@/components/ui/Price";
import { Select } from "@/components/ui/Field";
import {
  CustomerBreakdown,
  LedgerSummary,
  ProductBreakdown,
  RangeFilter,
  SectionTabs,
} from "@/components/admin/LedgerUI";
import { TrendChart } from "@/components/admin/TrendChart";
import { ExpensesPanel, PurchasesPanel, SuppliersPanel } from "@/components/admin/LedgerPanels";
import { AdsPanel, CostCard } from "@/components/admin/FinancePanels";
import { tri, useTx } from "@/components/admin/pageBuilder/editorI18n";
import { useAdminMixes, useAdminPacks, useCatalogue } from "@/hooks/usePacks";
import { packQuote } from "@/lib/packPricing";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";
import {
  useAdSpends,
  useCostsByOwner,
  useExpenses,
  useOrdersLedger,
  useProductCosts,
  useSaveProductCost,
  useStockPurchases,
  useSuppliers,
} from "@/hooks/useFinance";
import {
  adFacts,
  buildRange,
  buildSeries,
  byCustomer,
  byProduct,
  computeTotals,
  effectiveUnitCost,
  inRange,
  previousRange,
  spreadAdSpend,
  toLocalDay,
} from "@/lib/finance";
import type { CostFact, DateRange, SaleFact } from "@/lib/finance";
import { downloadCsv } from "@/lib/csv";
import { pickLang } from "@/lib/localized";
import { cn } from "@/lib/utils";

const TABS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: "overview", labelKey: "admin.fin.tabOverview" },
  { value: "costs", labelKey: "admin.fin.tabCosts" },
  { value: "ads", labelKey: "admin.fin.tabAds" },
  { value: "products", labelKey: "admin.fin.tabProducts" },
  { value: "clients", labelKey: "admin.fin.tabClients" },
  { value: "purchases", labelKey: "admin.fin.tabPurchases" },
  { value: "expenses", labelKey: "admin.fin.tabExpenses" },
  { value: "suppliers", labelKey: "admin.fin.tabSuppliers" },
];

type Basis = "booked" | "delivered";

export function AdminFinance() {
  const { t, lang } = useLanguage();
  const [range, setRange] = useState<DateRange>(() => buildRange("month"));
  const [tab, setTab] = useState("overview");
  const [basis, setBasis] = useState<Basis>("booked");

  const { data: orders } = useOrdersLedger();
  const { data: expenses } = useExpenses("online");
  const { data: purchases } = useStockPurchases("online");
  const { data: costRows } = useProductCosts();
  const { data: adSpends } = useAdSpends("online");

  // today's cost of each product (Σ of its sources, kept by the database)
  const costOf = useMemo(() => {
    const map = new Map((costRows ?? []).map((row) => [row.product_id, Number(row.cost_price)]));
    return (productId: string) => map.get(productId) ?? 0;
  }, [costRows]);

  // the website catalogue this ledger buys stock for
  const catalogue = useMemo(
    () =>
      (costRows ?? [])
        .filter((row) => row.product)
        .map((row) => ({
          id: row.product_id,
          name: pickLang(lang, row.product?.name_fr, row.product?.name_ar, row.product?.name_en) ?? "",
        })),
    [costRows, lang],
  );

  // On cash-on-delivery, booked and delivered are genuinely different
  // businesses: booked is the dispatcher's working view (and matches the
  // dashboard's revenue tile); delivered is cash actually collected.
  const facts: SaleFact[] = useMemo(() => {
    return (orders ?? [])
      .filter((order) =>
        basis === "delivered" ? order.status === "delivered" : order.status !== "cancelled",
      )
      .map((order) => ({
        id: order.id,
        reference: order.order_number,
        day: toLocalDay(order.created_at),
        customerName: order.customer_name,
        subtotal: Number(order.subtotal),
        discount: 0,
        shipping: Number(order.shipping),
        lines: (order.order_items ?? []).map((item) => ({
          itemKey: item.product_id ?? item.name_fr,
          itemName: pickLang(lang, item.name_fr, item.name_ar, item.name_en),
          quantity: item.quantity,
          unitPrice: Number(item.price),
          // the cost snapshotted on the order, or — for orders placed before
          // costs were entered — today's cost (a coffret / mix from its contents)
          unitCost: effectiveUnitCost(
            { productId: item.product_id, quantity: item.quantity, unitCost: Number(item.unit_cost ?? 0), contents: item.pack_contents },
            costOf,
          ),
        })),
      }));
  }, [orders, basis, lang, costOf]);

  // each campaign's spend, spread evenly over its days
  const adDays: CostFact[] = useMemo(() => spreadAdSpend(adFacts(adSpends)), [adSpends]);

  const expenseFacts: CostFact[] = useMemo(
    () =>
      (expenses ?? []).map((expense) => ({
        id: expense.id,
        day: toLocalDay(expense.spent_at),
        label: expense.label,
        amount: Number(expense.amount),
      })),
    [expenses],
  );

  const purchaseFacts: CostFact[] = useMemo(
    () =>
      (purchases ?? []).map((purchase) => ({
        id: purchase.id,
        day: toLocalDay(purchase.purchased_at),
        label: purchase.label ?? "—",
        amount: Number(purchase.total_cost),
      })),
    [purchases],
  );

  const windowed = useMemo(() => {
    const previous = previousRange(range);
    const pick = <T extends { day: string }>(rows: T[], r: DateRange) =>
      rows.filter((row) => inRange(row.day, r));

    return {
      sales: pick(facts, range),
      expenses: pick(expenseFacts, range),
      purchases: pick(purchaseFacts, range),
      ads: pick(adDays, range),
      previous: previous
        ? {
            sales: pick(facts, previous),
            expenses: pick(expenseFacts, previous),
            purchases: pick(purchaseFacts, previous),
            ads: pick(adDays, previous),
          }
        : null,
    };
  }, [facts, expenseFacts, purchaseFacts, adDays, range]);

  const totals = computeTotals(windowed.sales, windowed.expenses, windowed.purchases, windowed.ads);
  const previousTotals = windowed.previous
    ? computeTotals(
        windowed.previous.sales,
        windowed.previous.expenses,
        windowed.previous.purchases,
        windowed.previous.ads,
      )
    : null;

  const series = useMemo(
    () => buildSeries(windowed.sales, windowed.expenses, range, windowed.ads),
    [windowed.sales, windowed.expenses, windowed.ads, range],
  );

  const productRows = useMemo(() => byProduct(windowed.sales), [windowed.sales]);
  const customerRows = useMemo(() => byCustomer(windowed.sales), [windowed.sales]);

  const exportCsv = () => {
    downloadCsv(
      `finances-site-${toLocalDay(new Date())}.csv`,
      [
        t("admin.bd.product"),
        t("admin.bd.qty"),
        t("admin.bd.revenue"),
        t("admin.bd.cost"),
        t("admin.bd.profit"),
      ],
      productRows.map((row) => [
        row.name,
        row.quantity,
        row.revenue.toFixed(2),
        row.cost.toFixed(2),
        row.profit.toFixed(2),
      ]),
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">{t("admin.fin.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("admin.fin.subtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download size={15} />
          {t("admin.fin.export")}
        </Button>
      </div>

      <div className="mt-6 flex flex-wrap items-end gap-6">
        <RangeFilter range={range} onChange={setRange} />
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("admin.fin.basis")}</span>
          <Select
            className="w-44"
            value={basis}
            onChange={(e) => setBasis(e.target.value as Basis)}
          >
            <option value="booked">{t("admin.fin.basisBooked")}</option>
            <option value="delivered">{t("admin.fin.basisDelivered")}</option>
          </Select>
        </label>
      </div>
      <p className="mt-2 text-xs text-muted">{t("admin.fin.basisHint")}</p>

      <div className="mt-6">
        <LedgerSummary totals={totals} previous={previousTotals} />
      </div>

      <div className="mt-8">
        <SectionTabs tabs={TABS} active={tab} onChange={setTab} />
      </div>

      <div className="mt-6">
        {tab === "overview" && <TrendChart points={series} />}
        {tab === "products" && (
          <Panel className="overflow-hidden">
            <ProductBreakdown rows={productRows} />
          </Panel>
        )}
        {tab === "clients" && (
          <Panel className="overflow-hidden">
            <CustomerBreakdown rows={customerRows} />
          </Panel>
        )}
        {tab === "costs" && <CostsTab costOf={costOf} />}
        {tab === "ads" && <AdsPanel scope="online" sales={facts} />}
        {tab === "purchases" && (
          <PurchasesPanel scope="online" range={range} items={catalogue} />
        )}
        {tab === "expenses" && <ExpensesPanel scope="online" range={range} />}
        {tab === "suppliers" && <SuppliersPanel />}
      </div>
    </div>
  );
}

/**
 * What each product costs, built from its sources (0037), and what that means
 * for every way it is sold: each coffret offer and each mix size, at its real
 * selling price. Changing a source updates everything — orders already placed
 * keep the cost they were placed with, those placed before any cost existed
 * use today's.
 */
function CostsTab({ costOf }: { costOf: (productId: string) => number }) {
  const { t, lang } = useLanguage();
  const tx = useTx();
  const { data: catalogue } = useCatalogue(true);
  const { data: costRows } = useProductCosts();
  const { data: suppliers } = useSuppliers();
  const { data: packs } = useAdminPacks();
  const { data: mixes } = useAdminMixes();
  const saveCost = useSaveProductCost();
  const byOwner = useCostsByOwner("online");
  const [search, setSearch] = useState("");
  const supplierOf = new Map((costRows ?? []).map((row) => [row.product_id, row.supplier_id]));

  const products = (catalogue ?? []).filter((p) =>
    pickLang(lang, p.name_fr, p.name_ar, p.name_en).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const priceOf = (id: string) => {
    const p = catalogue?.find((x) => x.id === id);
    return p && p.status === "active" ? Number(p.price) : undefined;
  };

  // every way the products are sold, with its real price and cost
  const offerRows = (packs ?? [])
    .filter((pack) => pack.status === "published")
    .map((pack) => {
      const price = packQuote(pack.items ?? [], pack.pricing, priceOf)?.unit ?? 0;
      const cost = (pack.items ?? []).reduce((sum, it) => sum + costOf(it.product_id) * Math.max(1, it.quantity), 0);
      return { key: pack.id, name: pickLang(lang, pack.name_fr, pack.name_ar ?? pack.name_fr, pack.name_en), price, cost, range: null as null | [number, number] };
    });
  for (const mix of (mixes ?? []).filter((m) => m.status === "published")) {
    const costs = mix.product_ids.map(costOf);
    const lo = costs.length ? Math.min(...costs) : 0;
    const hi = costs.length ? Math.max(...costs) : 0;
    for (const size of [...mix.sizes].sort((a, b) => a.n - b.n)) {
      offerRows.push({
        key: `${mix.id}-${size.n}`,
        name: `${pickLang(lang, mix.name_fr, mix.name_ar ?? mix.name_fr, mix.name_en)} — ${size.n}`,
        price: size.price,
        cost: lo * size.n,
        range: [lo * size.n, hi * size.n],
      });
    }
  }

  return (
    <div className="space-y-8">
      <section>
        <p className="max-w-3xl text-xs text-muted">
          {tx(
            tri(
              "Ajoutez les sources de coût de chaque produit (capsules vides, café, boîte, étiquette, main d'œuvre…). Le total se calcule tout seul et sert pour chaque commande, chaque coffret et chaque mix.",
              "Add each product's cost sources (empty capsules, coffee, box, label, labour…). The total is calculated automatically and used for every order, coffret and mix.",
              "أضف مصادر تكلفة كل منتج (كبسولات فارغة، قهوة، علبة، ملصق، يد عاملة…). يُحسب المجموع تلقائياً ويُستعمل لكل طلب وكل علبة وكل تشكيلة.",
            ),
          )}
        </p>
        <Input className="mt-3 max-w-sm" placeholder={t("admin.cost.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="mt-4 space-y-2">
          {products.map((p) => (
            <CostCard
              key={p.id}
              scope="online"
              ownerId={p.id}
              name={pickLang(lang, p.name_fr, p.name_ar, p.name_en)}
              imageUrl={p.product_images?.[0]?.url}
              // sold only through offers: its own list price is not what it sells at
              sellPrice={p.packs_only ? null : Number(p.price)}
              components={byOwner.get(p.id) ?? []}
              extra={
                <label className="mt-4 block text-xs text-muted">
                  <span className="mb-1 block">{t("admin.cost.supplier")}</span>
                  <div className="w-56 max-w-full">
                  <Select
                    value={supplierOf.get(p.id) ?? ""}
                    onChange={(e) =>
                      saveCost.mutate({ product_id: p.id, cost_price: costOf(p.id), supplier_id: e.target.value || null })
                    }
                  >
                    <option value="">{t("admin.cost.noSupplier")}</option>
                    {(suppliers ?? []).map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </Select>
                  </div>
                </label>
              }
            />
          ))}
        </div>
      </section>

      {offerRows.length > 0 && (
        <section>
          <h2 className="font-display text-xl">{tx(tri("Ce que rapporte chaque offre", "What each offer earns", "ما يربحه كل عرض"))}</h2>
          <p className="mt-1 max-w-3xl text-xs text-muted">
            {tx(
              tri(
                "Calculé automatiquement à partir des coûts ci-dessus, au prix réel de l'offre (livraison non comprise : elle est payée par le client). Pour un mix, le coût dépend des capsules choisies : la fourchette va de la moins chère à la plus chère.",
                "Calculated automatically from the costs above, at the offer's real price (delivery excluded: the customer pays it). For a mix, the cost depends on the capsules chosen: the range goes from the cheapest to the most expensive.",
                "محسوب تلقائياً من التكاليف أعلاه بالسعر الحقيقي للعرض (دون التوصيل: يدفعه الزبون). في التشكيلة تتغير التكلفة حسب الكبسولات المختارة: من الأرخص إلى الأغلى.",
              ),
            )}
          </p>
          <Panel className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <th className="px-4 py-3 text-start">{tx(tri("Offre", "Offer", "العرض"))}</th>
                  <th className="px-4 py-3 text-end">{tx(tri("Prix", "Price", "السعر"))}</th>
                  <th className="px-4 py-3 text-end">{tx(tri("Coût", "Cost", "التكلفة"))}</th>
                  <th className="px-4 py-3 text-end">{tx(tri("Bénéfice brut", "Gross profit", "الربح الإجمالي"))}</th>
                  <th className="px-4 py-3 text-end">{tx(tri("Marge", "Margin", "الهامش"))}</th>
                </tr>
              </thead>
              <tbody>
                {offerRows.map((row) => {
                  // a mix's cost depends on the capsules chosen: show the
                  // real span (most expensive mix → cheapest), never a guess
                  const [costLo, costHi] = row.range ?? [row.cost, row.cost];
                  const spread = costLo !== costHi;
                  const profitLo = row.price - costHi;
                  const profitHi = row.price - costLo;
                  const pct = (v: number) => (row.price > 0 ? `${((v / row.price) * 100).toFixed(0)} %` : "—");
                  return (
                    <tr key={row.key} className="border-b border-line/60 last:border-0">
                      <td className="px-4 py-2.5">{row.name}</td>
                      <td className="px-4 py-2.5 text-end"><Price value={row.price} /></td>
                      <td className="px-4 py-2.5 text-end">
                        {spread ? (
                          <span dir="ltr" className="tabular-nums">
                            <Price value={costLo} /> – <Price value={costHi} />
                          </span>
                        ) : (
                          <Price value={costLo} />
                        )}
                      </td>
                      <td className={cn("px-4 py-2.5 text-end font-semibold", profitLo < 0 && "text-red-400")}>
                        {spread ? (
                          <span dir="ltr" className="tabular-nums">
                            <Price value={profitLo} /> – <Price value={profitHi} />
                          </span>
                        ) : (
                          <Price value={profitLo} />
                        )}
                      </td>
                      <td className={cn("px-4 py-2.5 text-end tabular-nums", profitLo < 0 && "text-red-400")} dir="ltr">
                        {spread ? `${pct(profitLo)} – ${pct(profitHi)}` : pct(profitLo)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </section>
      )}
    </div>
  );
}
