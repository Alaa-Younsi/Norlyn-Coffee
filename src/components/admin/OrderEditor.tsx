import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FieldWrapper, Input, Select } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { useDeliveryPrices } from "@/hooks/useDeliveryPrices";
import { useAdminMixes, useAdminPacks, useCatalogue } from "@/hooks/usePacks";
import { useLanguage } from "@/i18n/LanguageProvider";
import { formatPrice } from "@/lib/format";
import { pickLang } from "@/lib/localized";
import { orderErrorKey } from "@/lib/orderErrors";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { DeliveryType, MixOffer, Order, Pack, Product } from "@/types/db";

/**
 * Edit an order after the confirmation call (migration 0040).
 *
 * The browser only says WHAT the order contains — the same line shapes as the
 * checkout sends to place_order. `admin_edit_order` validates, prices, checks
 * stock and writes everything server-side; with `p_apply = false` it is a dry
 * run, which is what the live "after" totals below come from.
 */

type EditLine =
  | { key: string; kind: "product"; product_id: string; quantity: number }
  | { key: string; kind: "pack"; pack_id: string; quantity: number }
  | { key: string; kind: "mix"; mix_id: string; quantity: number; items: Record<string, number> };

interface Customer {
  name: string;
  phone: string;
  wilaya: string;
  city: string;
  delivery_type: DeliveryType;
}

interface Quote {
  subtotal: number;
  shipping: number;
  total: number;
}

const newKey = () => crypto.randomUUID();

/** the order's current lines, in the shape the editor (and the RPC) uses */
function linesFromOrder(order: Order): { lines: EditLine[]; unknown: number } {
  const lines: EditLine[] = [];
  let unknown = 0;
  for (const item of order.order_items ?? []) {
    if (item.mix_offer_id) {
      const items: Record<string, number> = {};
      for (const c of item.pack_contents ?? []) items[c.product_id] = (items[c.product_id] ?? 0) + c.quantity;
      lines.push({ key: newKey(), kind: "mix", mix_id: item.mix_offer_id, quantity: item.quantity, items });
    } else if (item.pack_id) {
      lines.push({ key: newKey(), kind: "pack", pack_id: item.pack_id, quantity: item.quantity });
    } else if (item.product_id) {
      lines.push({ key: newKey(), kind: "product", product_id: item.product_id, quantity: item.quantity });
    } else {
      unknown += 1;
    }
  }
  return { lines, unknown };
}

function payloadOf(lines: EditLine[]) {
  return lines.map((l) =>
    l.kind === "mix"
      ? {
          mix_id: l.mix_id,
          quantity: l.quantity,
          items: Object.entries(l.items)
            .filter(([, n]) => n > 0)
            .map(([product_id, quantity]) => ({ product_id, quantity })),
        }
      : l.kind === "pack"
        ? { pack_id: l.pack_id, quantity: l.quantity }
        : { product_id: l.product_id, quantity: l.quantity },
  );
}

const boxesOf = (l: Extract<EditLine, { kind: "mix" }>) => Object.values(l.items).reduce((a, n) => a + n, 0);

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

async function callEdit(orderId: string, body: string, apply: boolean): Promise<Quote> {
  const { items, customer } = JSON.parse(body) as { items: unknown; customer: unknown };
  const { data, error } = await supabase.rpc("admin_edit_order", {
    p_order_id: orderId,
    p_items: items,
    p_customer: customer,
    p_apply: apply,
  });
  if (error) throw new Error(error.message);
  const q = data as { subtotal: number | string; shipping: number | string; total: number | string };
  return { subtotal: Number(q.subtotal), shipping: Number(q.shipping), total: Number(q.total) };
}

function Stepper({
  value,
  min,
  max,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label="−"
        className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line text-ink transition-colors hover:border-brand disabled:cursor-default disabled:opacity-30"
      >
        <Minus size={13} />
      </button>
      <span className="w-7 text-center font-semibold tabular-nums">{value}</span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label="+"
        className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line text-ink transition-colors hover:border-brand disabled:cursor-default disabled:opacity-30"
      >
        <Plus size={13} />
      </button>
    </div>
  );
}

export function OrderEditor({ order, onClose }: { order: Order; onClose: () => void }) {
  const { t, lang } = useLanguage();
  const queryClient = useQueryClient();
  const { data: catalogue = [] } = useCatalogue(true);
  const { data: mixes = [] } = useAdminMixes();
  const { data: packs = [] } = useAdminPacks();
  const { data: wilayas = [] } = useDeliveryPrices(true);

  const initial = useMemo(() => linesFromOrder(order), [order]);
  const [lines, setLines] = useState<EditLine[]>(initial.lines);
  const [customer, setCustomer] = useState<Customer>({
    name: order.customer_name,
    phone: order.customer_phone,
    wilaya: order.wilaya,
    city: order.city,
    delivery_type: order.delivery_type,
  });

  const productById = useMemo(() => new Map(catalogue.map((p) => [p.id, p])), [catalogue]);
  const mixById = useMemo(() => new Map(mixes.map((m) => [m.id, m])), [mixes]);
  const packById = useMemo(() => new Map(packs.map((p) => [p.id, p])), [packs]);
  const name = (x: Product | MixOffer | Pack | undefined): string =>
    x ? (pickLang(lang, x.name_fr, x.name_ar, x.name_en) ?? x.name_fr) : "—";

  const body = useMemo(() => JSON.stringify({ items: payloadOf(lines), customer }), [lines, customer]);
  const debouncedBody = useDebounced(body, 450);

  // problems the editor can explain better than the server's error code
  const mixProblem = lines.find(
    (l): l is Extract<EditLine, { kind: "mix" }> =>
      l.kind === "mix" && !(mixById.get(l.mix_id)?.sizes ?? []).some((s) => s.n === boxesOf(l)),
  );
  const localError = lines.length === 0
    ? t("admin.orderEdit.empty")
    : mixProblem
      ? t("admin.orderEdit.mixSize")
          .replace("{name}", name(mixById.get(mixProblem.mix_id)))
          .replace("{count}", String(boxesOf(mixProblem)))
          .replace(
            "{sizes}",
            [...(mixById.get(mixProblem.mix_id)?.sizes ?? [])]
              .map((s) => s.n)
              .sort((a, b) => a - b)
              .join(" / "),
          )
      : null;

  const preview = useQuery({
    queryKey: ["order-edit-preview", order.id, debouncedBody],
    enabled: !localError,
    retry: false,
    staleTime: 0,
    queryFn: () => callEdit(order.id, debouncedBody, false),
  });

  const save = useMutation({
    mutationFn: () => callEdit(order.id, body, true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["order", order.id] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      onClose();
    },
  });

  const serverMessage = (raw: string | undefined): string => {
    if (!raw) return t("err.generic");
    if (raw.includes("ERR_ORDER_LOCKED: carrier")) return t("admin.orderEdit.lockedCarrier");
    if (raw.includes("ERR_ORDER_LOCKED")) return t("admin.orderEdit.lockedStatus");
    if (raw.includes("ERR_FORBIDDEN")) return t("admin.orderEdit.forbidden");
    if (/admin_edit_order/.test(raw) && /(Could not find|does not exist|schema cache)/i.test(raw)) {
      return t("admin.orderEdit.migration");
    }
    const stock = raw.match(/ERR_STOCK: ([a-z0-9-]+)/);
    if (stock) {
      const p = catalogue.find((x) => x.slug === stock[1]);
      return t("admin.orderEdit.stock").replace("{name}", p ? name(p) : stock[1]);
    }
    return t(orderErrorKey(raw));
  };

  const fresh = debouncedBody === body && !preview.isFetching;
  const error = localError ?? (preview.isError ? serverMessage(preview.error.message) : null);
  const saveError = save.isError ? serverMessage(save.error.message) : null;
  const canSave = !localError && fresh && preview.isSuccess && !save.isPending;

  const update = (key: string, fn: (l: EditLine) => EditLine) =>
    setLines((prev) => prev.map((l) => (l.key === key ? fn(l) : l)));
  const remove = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  const add = (value: string) => {
    const [kind, id] = value.split(":");
    if (!id) return;
    if (kind === "mix") setLines((p) => [...p, { key: newKey(), kind: "mix", mix_id: id, quantity: 1, items: {} }]);
    if (kind === "pack") setLines((p) => [...p, { key: newKey(), kind: "pack", pack_id: id, quantity: 1 }]);
    if (kind === "product") setLines((p) => [...p, { key: newKey(), kind: "product", product_id: id, quantity: 1 }]);
  };

  const publishedMixes = mixes.filter((m) => m.status === "published");
  const publishedPacks = packs.filter((p) => p.status === "published");
  const singles = catalogue.filter((p) => p.status === "active" && !p.packs_only);
  const wilayaOptions = wilayas.some((w) => w.wilaya === customer.wilaya)
    ? wilayas.map((w) => w.wilaya)
    : [customer.wilaya, ...wilayas.map((w) => w.wilaya)];

  const row = (label: string, before: number, after: number | undefined, strong = false) => (
    <div className={cn("flex justify-between gap-3", strong && "pt-1 font-semibold")}>
      <span className="text-muted">{label}</span>
      <span className="tabular-nums">
        <span className={cn(after !== undefined && after !== before && "text-muted line-through")}>
          {formatPrice(before)}
        </span>
        {after !== undefined && after !== before && (
          <span className={cn("ms-2", strong ? "text-brand" : "text-ink")}>{formatPrice(after)}</span>
        )}
      </span>
    </div>
  );

  return (
    <Panel className="mt-5 border-brand/40 p-6">
      <h2 className="font-display text-xl">{t("admin.orderEdit.title")}</h2>
      <p className="mt-1 text-sm text-muted">{t("admin.orderEdit.hint")}</p>
      {initial.unknown > 0 && (
        <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {t("admin.orderEdit.unknownLine")}
        </p>
      )}

      {/* ------------------------------------------------------- customer */}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <FieldWrapper label={t("checkout.name")}>
          <Input value={customer.name} maxLength={80} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
        </FieldWrapper>
        <FieldWrapper label={t("admin.orders.phone")}>
          <Input
            value={customer.phone}
            dir="ltr"
            inputMode="tel"
            maxLength={10}
            onChange={(e) => setCustomer({ ...customer, phone: e.target.value.replace(/\D/g, "") })}
          />
        </FieldWrapper>
        <FieldWrapper label={t("checkout.wilaya")}>
          <Select value={customer.wilaya} onChange={(e) => setCustomer({ ...customer, wilaya: e.target.value })}>
            {wilayaOptions.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </Select>
        </FieldWrapper>
        <FieldWrapper label={t("checkout.city")}>
          <Input value={customer.city} maxLength={80} onChange={(e) => setCustomer({ ...customer, city: e.target.value })} />
        </FieldWrapper>
        <FieldWrapper label={t("checkout.deliveryType")}>
          <Select
            value={customer.delivery_type}
            onChange={(e) => setCustomer({ ...customer, delivery_type: e.target.value as DeliveryType })}
          >
            <option value="home">{t("checkout.home")}</option>
            <option value="office">{t("checkout.office")}</option>
          </Select>
        </FieldWrapper>
      </div>

      {/* ---------------------------------------------------------- lines */}
      <h3 className="mt-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted">
        {t("admin.orderEdit.items")}
      </h3>
      <ul className="mt-3 space-y-3">
        {lines.map((l) => {
          const mix = l.kind === "mix" ? mixById.get(l.mix_id) : undefined;
          const title =
            l.kind === "mix" ? name(mix) : l.kind === "pack" ? name(packById.get(l.pack_id)) : name(productById.get(l.product_id));
          const max = l.kind === "mix" ? (mix?.max_per_order ?? 5) : l.kind === "pack" ? (packById.get(l.pack_id)?.max_per_order ?? 10) : 20;
          return (
            <li key={l.key} className="rounded-2xl border border-line bg-panel/60 p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {/* own row on a phone, so the title never runs under the controls */}
                <span className="min-w-0 basis-full font-medium sm:basis-0 sm:flex-1">
                  {l.kind !== "product" && (
                    <span className="me-2 rounded-full bg-brand/15 px-2 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wider text-brand">
                      {l.kind === "mix" ? t("mix.badge") : t("pb.pack")}
                    </span>
                  )}
                  {title}
                  {l.kind === "mix" && (
                    <span className="ms-2 text-sm text-muted">
                      {t("admin.orderEdit.boxes").replace("{count}", String(boxesOf(l)))}
                    </span>
                  )}
                </span>
                <span className="ms-auto text-xs text-muted sm:ms-0">{t("admin.orderEdit.times")}</span>
                <Stepper
                  value={l.quantity}
                  min={1}
                  max={max}
                  label={t("admin.orderEdit.times")}
                  onChange={(n) => update(l.key, (x) => ({ ...x, quantity: n }))}
                />
                <button
                  type="button"
                  onClick={() => remove(l.key)}
                  aria-label={t("admin.orderEdit.remove")}
                  title={t("admin.orderEdit.remove")}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-red-500 hover:bg-red-500/10"
                >
                  <Trash2 size={15} />
                </button>
              </div>

              {l.kind === "mix" && mix && (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {mix.product_ids.map((pid) => {
                    const p = productById.get(pid);
                    const n = l.items[pid] ?? 0;
                    return (
                      <li
                        key={pid}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm",
                          n > 0 ? "border-brand/50 bg-brand/5" : "border-line",
                        )}
                      >
                        {p?.product_images?.[0] && (
                          <img src={p.product_images[0].url} alt="" width={32} height={32} className="h-8 w-8 object-contain" />
                        )}
                        <span className="min-w-0 flex-1 truncate">{name(p)}</span>
                        <Stepper
                          value={n}
                          min={0}
                          max={50}
                          label={name(p)}
                          onChange={(v) =>
                            update(l.key, (x) => (x.kind === "mix" ? { ...x, items: { ...x.items, [pid]: v } } : x))
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <Select className="mt-3" value="" onChange={(e) => add(e.target.value)}>
        <option value="">{t("admin.orderEdit.add")}</option>
        {publishedMixes.length > 0 && (
          <optgroup label={t("admin.orderEdit.groupMixes")}>
            {publishedMixes.map((m) => (
              <option key={m.id} value={`mix:${m.id}`}>
                {name(m)}
              </option>
            ))}
          </optgroup>
        )}
        {publishedPacks.length > 0 && (
          <optgroup label={t("admin.orderEdit.groupPacks")}>
            {publishedPacks.map((p) => (
              <option key={p.id} value={`pack:${p.id}`}>
                {name(p)}
              </option>
            ))}
          </optgroup>
        )}
        {singles.length > 0 && (
          <optgroup label={t("admin.orderEdit.groupProducts")}>
            {singles.map((p) => (
              <option key={p.id} value={`product:${p.id}`}>
                {name(p)}
              </option>
            ))}
          </optgroup>
        )}
      </Select>

      {/* -------------------------------------------------------- totals */}
      <div className="mt-6 space-y-1.5 border-t border-line pt-4 text-sm">
        <div className="flex justify-end gap-6 text-[11px] uppercase tracking-[0.18em] text-muted">
          <span>
            {t("admin.orderEdit.before")} → {t("admin.orderEdit.after")}
          </span>
        </div>
        {row(t("checkout.subtotal"), Number(order.subtotal), preview.data?.subtotal)}
        {row(t("checkout.shipping"), Number(order.shipping), preview.data?.shipping)}
        {row(t("checkout.total"), Number(order.total), preview.data?.total, true)}
        {!localError && (!fresh || preview.isLoading) && (
          <p className="text-end text-xs text-muted">{t("admin.orderEdit.computing")}</p>
        )}
      </div>

      {(error || saveError) && (
        <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {saveError ?? error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <Button onClick={() => save.mutate()} disabled={!canSave}>
          {save.isPending ? t("common.saving") : t("admin.orderEdit.save")}
        </Button>
        <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
          {t("admin.orderEdit.cancel")}
        </Button>
      </div>
    </Panel>
  );
}
