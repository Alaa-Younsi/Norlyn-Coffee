import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, Megaphone, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FieldWrapper, Input, Select, Textarea } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Price } from "@/components/ui/Price";
import { tri, useTx } from "@/components/admin/pageBuilder/editorI18n";
import type { Tri } from "@/components/admin/pageBuilder/editorI18n";
import {
  useAdSpends,
  useDeleteAdSpend,
  useDeleteCostComponent,
  useSaveAdSpend,
  useSaveCostComponent,
} from "@/hooks/useFinance";
import type { AdSpendInput } from "@/hooks/useFinance";
import { adFacts, adPerformance, toLocalDay } from "@/lib/finance";
import type { SaleFact } from "@/lib/finance";
import { cn } from "@/lib/utils";
import type { AdCurrency, AdPlatform, CostComponent, LedgerScope } from "@/types/db";

/* =============================================================== cost sources */

/**
 * The sources of ONE product's cost. Each line is a source and its amount;
 * the database adds them up into the product's cost (trigger, 0037), which is
 * what every order line, coffret and mix is costed from.
 */
export function CostSourcesEditor({
  scope,
  ownerId,
  components,
}: {
  scope: LedgerScope;
  ownerId: string;
  components: CostComponent[];
}) {
  const tx = useTx();
  const save = useSaveCostComponent();
  const remove = useDeleteCostComponent();
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const owner = scope === "online" ? { product_id: ownerId } : { store_product_id: ownerId };
  const total = components.reduce((sum, c) => sum + Number(c.amount), 0);

  const add = () => {
    const value = Number(amount);
    if (!label.trim() || !Number.isFinite(value) || value < 0) return;
    save.mutate(
      { scope, ...owner, label: label.trim(), amount: value, sort_order: components.length },
      {
        onSuccess: () => {
          setLabel("");
          setAmount("");
        },
      },
    );
  };

  return (
    <div className="space-y-2">
      {components.map((c) => (
        <div key={c.id} className="flex items-center gap-2">
          {/* sized WRAPPERS: Input carries w-full, and cn() does not merge a
              width class into it (the field collapsed to a sliver) */}
          <div className="min-w-0 flex-1">
          <Input
            defaultValue={c.label}
            aria-label={tx(tri("Source du coût", "Cost source", "مصدر التكلفة"))}
            onBlur={(e) => {
              const next = e.target.value.trim();
              // an emptied name is not a change: put the saved one back
              if (!next) e.target.value = c.label;
              else if (next !== c.label) save.mutate({ ...c, label: next });
            }}
          />
          </div>
          <div className="w-32 shrink-0">
          <Input
            type="number"
            min={0}
            step="0.01"
            dir="ltr"
            defaultValue={Number(c.amount)}
            aria-label={tx(tri("Montant (DA)", "Amount (DA)", "المبلغ (دج)"))}
            onBlur={(e) => {
              // an emptied field reads as Number("") === 0: that must not
              // silently wipe the cost — put the saved amount back instead
              const raw = e.target.value.trim();
              const next = Number(raw);
              if (raw === "" || !Number.isFinite(next) || next < 0) {
                e.target.value = String(Number(c.amount));
                return;
              }
              if (next !== Number(c.amount)) save.mutate({ ...c, amount: next });
            }}
          />
          </div>
          <button
            type="button"
            onClick={() => remove.mutate(c.id)}
            aria-label={tx(tri("Supprimer cette source", "Delete this source", "حذف هذا المصدر"))}
            className="cursor-pointer rounded-full p-2 text-muted hover:text-red-400"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className="min-w-0 flex-1">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={tx(tri("Ex. : capsules vides, café, boîte, étiquette…", "E.g. empty capsules, coffee, box, label…", "مثال: كبسولات فارغة، قهوة، علبة…"))}
          aria-label={tx(tri("Nouvelle source", "New source", "مصدر جديد"))}
        />
        </div>
        <div className="w-32 shrink-0">
        <Input
          type="number"
          min={0}
          step="0.01"
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="DA"
          aria-label={tx(tri("Montant (DA)", "Amount (DA)", "المبلغ (دج)"))}
        />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={save.isPending || !label.trim() || amount === ""}>
          <Plus size={14} />
          {tx(tri("Ajouter", "Add", "إضافة"))}
        </Button>
      </form>

      <p className="flex items-center justify-between border-t border-line pt-2 text-sm">
        <span className="text-muted">{tx(tri("Coût total (calculé)", "Total cost (calculated)", "التكلفة الإجمالية (محسوبة)"))}</span>
        <Price value={total} className="font-semibold tabular-nums" />
      </p>
    </div>
  );
}

/** One product (or shop item) with its sources, folded until opened. */
export function CostCard({
  scope,
  ownerId,
  name,
  imageUrl,
  sellPrice,
  sellLabel,
  components,
  extra,
}: {
  scope: LedgerScope;
  ownerId: string;
  name: string;
  imageUrl?: string | null;
  /** the price it sells at, for the margin; null when it has no single price */
  sellPrice: number | null;
  sellLabel?: string;
  components: CostComponent[];
  extra?: ReactNode;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const total = components.reduce((sum, c) => sum + Number(c.amount), 0);
  const margin = sellPrice && sellPrice > 0 ? (sellPrice - total) / sellPrice : null;
  return (
    <Panel className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-3 p-4 text-start"
      >
        {imageUrl && <img src={imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-contain" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block text-xs text-muted">
            {components.length === 0
              ? tx(tri("Aucune source — coût 0 DA", "No source yet — cost 0 DA", "لا يوجد مصدر — التكلفة 0 دج"))
              : components.map((c) => c.label).join(" · ")}
          </span>
        </span>
        <span className="shrink-0 text-end">
          <Price value={total} className={cn("block font-semibold tabular-nums", total === 0 && "text-amber-500")} />
          {margin !== null && (
            <span className={cn("block text-[0.75rem] tabular-nums", margin < 0 ? "text-red-400" : "text-muted")} dir="ltr">
              {sellLabel ?? tx(tri("marge", "margin", "الهامش"))} {(margin * 100).toFixed(0)} %
            </span>
          )}
        </span>
        <ChevronDown size={16} className={cn("shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line p-4">
          <CostSourcesEditor scope={scope} ownerId={ownerId} components={components} />
          {extra}
        </div>
      )}
    </Panel>
  );
}

/* ================================================================ advertising */

const PLATFORMS: { value: AdPlatform; label: Tri }[] = [
  { value: "meta", label: tri("Facebook / Instagram", "Facebook / Instagram", "فيسبوك / إنستغرام") },
  { value: "tiktok", label: tri("TikTok", "TikTok", "تيك توك") },
  { value: "google", label: tri("Google", "Google", "غوغل") },
  { value: "snapchat", label: tri("Snapchat", "Snapchat", "سناب شات") },
  { value: "influencer", label: tri("Influenceur", "Influencer", "مؤثر") },
  { value: "other", label: tri("Autre", "Other", "أخرى") },
];

type Draft = Omit<AdSpendInput, "amount" | "rate"> & { amount: string; rate: string };

const emptyDraft = (scope: LedgerScope): Draft => {
  const today = toLocalDay(new Date());
  return { scope, label: "", platform: "meta", starts_on: today, ends_on: today, amount: "", currency: "DZD", rate: "1", notes: "" };
};


/**
 * Campaigns: what was spent between two dates, and how the orders placed in
 * that window did — revenue, ROAS, cost per order, profit after the ads.
 */
export function AdsPanel({ scope, sales }: { scope: LedgerScope; sales: SaleFact[] }) {
  const tx = useTx();
  const { data: spends } = useAdSpends(scope);
  const save = useSaveAdSpend();
  const remove = useDeleteAdSpend();
  const [draft, setDraft] = useState<Draft | null>(null);

  const rows = useMemo(() => adPerformance(adFacts(spends), sales), [spends, sales]);
  const byId = new Map((spends ?? []).map((s) => [s.id, s]));
  const amountDa = draft ? (Number(draft.amount) || 0) * (draft.currency === "DZD" ? 1 : Number(draft.rate) || 0) : 0;
  const platformLabel = (p: string) => tx(PLATFORMS.find((x) => x.value === p)?.label ?? tri(p, p, p));

  const submit = () => {
    if (!draft) return;
    const amount = Number(draft.amount);
    const rate = draft.currency === "DZD" ? 1 : Number(draft.rate);
    // the same guard as the database: never save an empty amount as 0
    if (!draft.label.trim() || draft.amount.trim() === "" || !(amount >= 0) || !(rate > 0) || draft.ends_on < draft.starts_on) return;
    save.mutate(
      { ...draft, label: draft.label.trim(), amount, rate, notes: draft.notes?.trim() || null },
      { onSuccess: () => setDraft(null) },
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-xs text-muted">
          {tx(
            tri(
              "Chaque campagne est répartie sur ses jours : un filtre de dates prend exactement sa part. Les commandes comptées sont celles passées pendant la campagne (si deux campagnes tournent en même temps, elles voient les mêmes commandes). Ne saisissez pas aussi la publicité dans « Charges » : elle serait comptée deux fois.",
              "Each campaign is spread over its days: a date filter takes exactly its share. The orders counted are those placed during the campaign (two campaigns running at the same time see the same orders). Don't also enter ads under “Expenses”: they would be counted twice.",
              "كل حملة موزعة على أيامها: فلتر التواريخ يأخذ حصته بالضبط. الطلبات المحسوبة هي التي تمت خلال الحملة (حملتان في نفس الفترة تريان نفس الطلبات). لا تُدخل الإعلانات أيضاً في «المصاريف»: ستُحسب مرتين.",
            ),
          )}
        </p>
        {!draft && (
          <Button size="sm" onClick={() => setDraft(emptyDraft(scope))}>
            <Plus size={15} />
            {tx(tri("Ajouter une campagne", "Add a campaign", "إضافة حملة"))}
          </Button>
        )}
      </div>

      {draft && (
        <Panel className="mt-4 p-5">
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <FieldWrapper label={tx(tri("Nom de la campagne", "Campaign name", "اسم الحملة"))} className="sm:col-span-2">
              <Input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} required maxLength={120} />
            </FieldWrapper>
            <FieldWrapper label={tx(tri("Plateforme", "Platform", "المنصة"))}>
              <Select value={draft.platform} onChange={(e) => setDraft({ ...draft, platform: e.target.value as AdPlatform })}>
                {PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {tx(p.label)}
                  </option>
                ))}
              </Select>
            </FieldWrapper>
            <div />
            <FieldWrapper label={tx(tri("Du", "From", "من"))}>
              <Input type="date" value={draft.starts_on} onChange={(e) => setDraft({ ...draft, starts_on: e.target.value })} required />
            </FieldWrapper>
            <FieldWrapper label={tx(tri("Au (inclus)", "To (included)", "إلى (ضمناً)"))}>
              <Input type="date" value={draft.ends_on} min={draft.starts_on} onChange={(e) => setDraft({ ...draft, ends_on: e.target.value })} required />
            </FieldWrapper>
            <FieldWrapper label={tx(tri("Montant dépensé", "Amount spent", "المبلغ المصروف"))}>
              <Input type="number" min={0} step="0.01" dir="ltr" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} required />
            </FieldWrapper>
            <FieldWrapper label={tx(tri("Devise", "Currency", "العملة"))}>
              <Select
                value={draft.currency}
                onChange={(e) => setDraft({ ...draft, currency: e.target.value as AdCurrency, rate: e.target.value === "DZD" ? "1" : draft.rate === "1" ? "" : draft.rate })}
              >
                <option value="DZD">DA</option>
                <option value="USD">USD $</option>
                <option value="EUR">EUR €</option>
              </Select>
            </FieldWrapper>
            {draft.currency !== "DZD" && (
              <FieldWrapper
                label={tx(tri(`Taux payé (DA pour 1 ${draft.currency})`, `Rate paid (DA for 1 ${draft.currency})`, `السعر المدفوع (دج مقابل 1 ${draft.currency})`))}
              >
                <Input type="number" min={0.0001} step="0.01" dir="ltr" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} required />
              </FieldWrapper>
            )}
            <FieldWrapper label={tx(tri("Notes", "Notes", "ملاحظات"))} className="sm:col-span-2">
              <Textarea rows={1} value={draft.notes ?? ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} maxLength={500} />
            </FieldWrapper>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
              <span className="text-sm text-muted">
                {tx(tri("Total en DA :", "Total in DA:", "المجموع بالدينار:"))} <Price value={amountDa} className="font-semibold text-ink" />
              </span>
              <Button type="submit" size="sm" disabled={save.isPending}>
                {tx(tri("Enregistrer", "Save", "حفظ"))}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {tx(tri("Annuler", "Cancel", "إلغاء"))}
              </Button>
            </div>
          </form>
        </Panel>
      )}

      {rows.length === 0 ? (
        <Panel className="mt-4 flex flex-col items-center gap-3 p-10 text-center">
          <Megaphone size={28} className="text-brand" />
          <p className="text-sm text-muted">
            {tx(tri("Aucune campagne enregistrée pour l'instant.", "No campaign recorded yet.", "لم تُسجل أي حملة بعد."))}
          </p>
        </Panel>
      ) : (
        <Panel className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                <th className="px-4 py-3 text-start">{tx(tri("Campagne", "Campaign", "الحملة"))}</th>
                <th className="px-4 py-3 text-end">{tx(tri("Dépensé", "Spent", "المصروف"))}</th>
                <th className="px-4 py-3 text-end">{tx(tri("Commandes", "Orders", "الطلبات"))}</th>
                <th className="px-4 py-3 text-end">{tx(tri("Ventes", "Sales", "المبيعات"))}</th>
                <th className="px-4 py-3 text-end">ROAS</th>
                <th className="px-4 py-3 text-end">{tx(tri("Coût / commande", "Cost / order", "التكلفة / طلب"))}</th>
                <th className="px-4 py-3 text-end">{tx(tri("Bénéfice après pub", "Profit after ads", "الربح بعد الإعلان"))}</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const spend = byId.get(r.id);
                return (
                  <tr key={r.id} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-3">
                      <span className="block font-medium">{r.label}</span>
                      <span className="block text-xs text-muted" dir="ltr">
                        {platformLabel(r.platform)} · {r.from} → {r.to}
                        {spend && spend.currency !== "DZD" ? ` · ${spend.amount} ${spend.currency} × ${spend.rate}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-end"><Price value={r.spend} /></td>
                    <td className="px-4 py-3 text-end tabular-nums">{r.orders}</td>
                    <td className="px-4 py-3 text-end"><Price value={r.revenue} /></td>
                    <td className={cn("px-4 py-3 text-end tabular-nums", r.roas !== null && r.roas < 1 && "text-red-400")} dir="ltr">
                      {r.roas === null ? "—" : `× ${r.roas.toFixed(2)}`}
                    </td>
                    <td className="px-4 py-3 text-end">{r.costPerOrder === null ? "—" : <Price value={r.costPerOrder} />}</td>
                    <td className={cn("px-4 py-3 text-end font-semibold", r.netAfterAds < 0 && "text-red-400")}>
                      <Price value={r.netAfterAds} />
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex justify-end gap-1">
                        {spend && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setDraft({
                                id: spend.id,
                                scope,
                                label: spend.label,
                                platform: spend.platform,
                                starts_on: spend.starts_on,
                                ends_on: spend.ends_on,
                                amount: String(spend.amount),
                                currency: spend.currency,
                                rate: String(spend.rate),
                                notes: spend.notes ?? "",
                              })
                            }
                          >
                            {tx(tri("Modifier", "Edit", "تعديل"))}
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(tx(tri(`Supprimer « ${r.label} » ?`, `Delete “${r.label}”?`, `حذف «${r.label}»؟`)))) remove.mutate(r.id);
                          }}
                          aria-label={tx(tri("Supprimer", "Delete", "حذف"))}
                          className="cursor-pointer rounded-full p-2 text-muted hover:text-red-400"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
