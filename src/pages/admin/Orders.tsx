import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Download, RefreshCw, Search, Send, Trash2, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { Price } from "@/components/ui/Price";
import { Select } from "@/components/ui/Field";
import { DeleteAllOrdersModal } from "@/components/admin/DeleteAllOrdersModal";
import { tri, useTx } from "@/components/admin/pageBuilder/editorI18n";
import { useAuth } from "@/hooks/useAuth";
import { useAdminProfile } from "@/hooks/useAdminProfile";
import { StatusBadge } from "./components/StatusBadge";
import { ordersQueryOptions, ORDERS_LIMIT, useUpdateOrderStatus } from "@/hooks/useOrders";
import { useCarrierStatusLabel, useSendToCarrier, useShipParcels, useSyncParcels } from "@/hooks/useCarrier";
import { useLanguage } from "@/i18n/LanguageProvider";
import { exportOrders } from "@/lib/exportOrders";
import { supabase } from "@/lib/supabase";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Order, OrderStatus } from "@/types/db";

// Pending first, then the fulfilment pipeline, cancelled last — this mirrors
// what a dispatcher actually does all day: confirm the new ones, then track
// what's moving. Sections open by default only where action is expected.
const STATUSES: OrderStatus[] = ["pending", "confirmed", "shipped", "delivered", "cancelled"];
const DEFAULT_OPEN: Record<OrderStatus, boolean> = {
  pending: true,
  confirmed: true,
  shipped: false,
  delivered: false,
  cancelled: false,
};

function matchesSearch(order: Order, query: string): boolean {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  return (
    order.order_number.toLowerCase().includes(q) ||
    order.customer_name.toLowerCase().includes(q) ||
    order.customer_phone.toLowerCase().includes(q)
  );
}

export function AdminOrders() {
  const { t, lang } = useLanguage();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Record<OrderStatus, boolean>>(DEFAULT_OPEN);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tx = useTx();
  // deleting orders is the owner's alone — the database enforces it too
  // (0039: delete policy = is_owner()); workers never see these controls
  const { session } = useAuth();
  const { isOwner } = useAdminProfile(session?.user.id);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  // Board-rail filter: null = every non-empty section shows, one status =
  // only that section shows (forced open, even if it turns out empty — the
  // tap still needs to give feedback).
  const [boardFilter, setBoardFilter] = useState<OrderStatus | null>(null);
  const updateStatus = useUpdateOrderStatus();

  const results = useQueries({
    queries: STATUSES.map((status) => ordersQueryOptions(status)),
  });

  const byStatus = useMemo(() => {
    const map = {} as Record<OrderStatus, Order[]>;
    STATUSES.forEach((status, i) => {
      const rows = results[i].data ?? [];
      map[status] = rows.filter((o) => matchesSearch(o, search));
    });
    return map;
  }, [results, search]);

  // Board tiles reflect the true per-status count/total regardless of the
  // search box — they're a dispatcher's at-a-glance summary, not a filtered view.
  const boardTotals = useMemo(() => {
    const map = {} as Record<OrderStatus, { count: number; money: number }>;
    STATUSES.forEach((status, i) => {
      const rows = results[i].data ?? [];
      map[status] = { count: rows.length, money: rows.reduce((sum, o) => sum + Number(o.total), 0) };
    });
    return map;
  }, [results]);

  const allRows = useMemo(() => STATUSES.flatMap((s) => byStatus[s]), [byStatus]);

  // ---- ECOTRACK: bulk send / pickup / refresh (unfiltered by the search box)
  const everyRow = useMemo(() => results.flatMap((r) => r.data ?? []), [results]);
  const toSend = everyRow.filter((o) => o.status === "confirmed" && !o.tracking);
  const toShip = everyRow.filter((o) => o.tracking && o.carrier_status === "prete_a_expedier");
  const tracked = everyRow.some((o) => o.tracking);
  const sendMany = useSendToCarrier();
  const shipMany = useShipParcels();
  const syncAll = useSyncParcels();
  const [carrierMsg, setCarrierMsg] = useState<string | null>(null);
  const report = (list: { ok: boolean; error?: string; id: string }[]) => {
    const ko = list.filter((r) => !r.ok);
    const head = t("carrier.result").replace("{ok}", String(list.length - ko.length)).replace("{ko}", String(ko.length));
    const numberOf = (id: string) => everyRow.find((o) => o.id === id)?.order_number ?? id;
    setCarrierMsg([head, ...ko.slice(0, 5).map((r) => `${numberOf(r.id)} — ${r.error ?? ""}`)].join("\n"));
  };
  const runChunks = async (ids: string[], fn: (chunk: string[]) => Promise<{ results: { ok: boolean; error?: string; id: string }[] }>) => {
    const all: { ok: boolean; error?: string; id: string }[] = [];
    for (let i = 0; i < ids.length; i += 25) all.push(...(await fn(ids.slice(i, i + 25))).results);
    report(all);
  };
  // the carrier's statuses refresh by themselves when the desk opens (at most every 10 min)
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current || !tracked) return;
    synced.current = true;
    let last = 0;
    try {
      last = Number(localStorage.getItem("ecotrack-last-sync") ?? 0);
    } catch {
      /* private mode */
    }
    if (Date.now() - last < 10 * 60_000) return;
    try {
      localStorage.setItem("ecotrack-last-sync", String(Date.now()));
    } catch {
      /* private mode */
    }
    syncAll.mutate(undefined);
  }, [tracked, syncAll]);
  const totalUnfiltered = results.reduce((sum, r) => sum + (r.data?.length ?? 0), 0);
  const anyLoading = results.some((r) => r.isLoading);

  const deleteAll = useMutation({
    mutationFn: async () => {
      // Supabase refuses an unfiltered .delete(); order_items go with it via
      // the FK cascade.
      const { error } = await supabase.from("orders").delete().not("id", "is", null);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["orders-ledger"] });
      setConfirmDelete(false);
      setPicked(new Set());
    },
  });

  // the selection keeps only orders still on the page (deleted / filtered-out
  // ids drop out by derivation, not by an effect)
  const visibleIds = useMemo(() => new Set(STATUSES.flatMap((st) => byStatus[st].map((o) => o.id))), [byStatus]);
  const selectedIds = useMemo(() => [...picked].filter((id) => visibleIds.has(id)), [picked, visibleIds]);
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleMany = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const deleteSelected = useMutation({
    mutationFn: async (ids: string[]) => {
      // in batches (the id list travels in the URL); `.select` returns what was
      // REALLY deleted — RLS refuses silently (0 rows), never with an error
      let deleted = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const { data, error } = await supabase.from("orders").delete().in("id", chunk).select("id");
        if (error) throw error;
        deleted += data?.length ?? 0;
      }
      if (deleted < ids.length) throw new Error("ERR_FORBIDDEN");
      return deleted;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["orders-ledger"] });
      setPicked(new Set());
    },
  });

  const confirmDeleteSelected = () => {
    const ids = selectedIds;
    if (ids.length === 0) return;
    const sentToCarrier = STATUSES.flatMap((st) => byStatus[st]).filter((o) => ids.includes(o.id) && o.tracking).length;
    const message = [
      tx(
        tri(
          `Supprimer définitivement ${ids.length} commande(s) ? Cette action est irréversible.`,
          `Permanently delete ${ids.length} order(s)? This cannot be undone.`,
          `حذف ${ids.length} طلب(ات) نهائياً؟ لا يمكن التراجع.`,
        ),
      ),
      tx(
        tri(
          "Le stock des commandes en attente ou confirmées est remis en rayon.",
          "Stock from pending or confirmed orders goes back on the shelf.",
          "يُعاد مخزون الطلبات المعلّقة أو المؤكدة.",
        ),
      ),
      sentToCarrier > 0
        ? tx(
            tri(
              `⚠ ${sentToCarrier} déjà envoyée(s) à ECOTRACK : annulez aussi le colis chez eux.`,
              `⚠ ${sentToCarrier} already sent to ECOTRACK: cancel the parcel there too.`,
              `⚠ ${sentToCarrier} أُرسلت إلى ECOTRACK: ألغِ الطرد لديهم أيضاً.`,
            ),
          )
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (confirm(message)) deleteSelected.mutate(ids);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl">{t("admin.nav.orders")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted start-3.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("admin.orders.search")}
              aria-label={t("admin.orders.search")}
              className="w-56 rounded-full border border-line bg-panel py-2 text-sm ps-9 pe-4 text-ink placeholder:text-muted/70 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </div>
          {toSend.length > 0 && (
            <Button
              size="sm"
              disabled={sendMany.isPending}
              onClick={() => void runChunks(toSend.map((o) => o.id), (ids) => sendMany.mutateAsync({ ids }))}
            >
              <Send size={15} />
              {t("carrier.sendConfirmed")} ({toSend.length})
            </Button>
          )}
          {toShip.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={shipMany.isPending}
              onClick={() => void runChunks(toShip.map((o) => o.id), (ids) => shipMany.mutateAsync(ids))}
            >
              <Truck size={15} />
              {t("carrier.shipAll")} ({toShip.length})
            </Button>
          )}
          {tracked && (
            <Button size="sm" variant="ghost" disabled={syncAll.isPending} onClick={() => syncAll.mutate(undefined)}>
              <RefreshCw size={15} className={syncAll.isPending ? "animate-spin" : undefined} />
              {t("carrier.syncAll")}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void exportOrders(allRows)}
            disabled={allRows.length === 0}
          >
            <Download size={15} />
            {t("admin.orders.export")}
          </Button>
          {isOwner && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmDelete(true)}
              disabled={totalUnfiltered === 0}
            >
              <Trash2 size={15} />
              {t("admin.orders.deleteAll")}
            </Button>
          )}
        </div>
      </div>

      {confirmDelete && isOwner && (
        <DeleteAllOrdersModal
          count={totalUnfiltered}
          deleting={deleteAll.isPending}
          onExport={() => void exportOrders(results.flatMap((r) => r.data ?? []))}
          onConfirm={() => deleteAll.mutate()}
          onClose={() => setConfirmDelete(false)}
        />
      )}

      {carrierMsg && (
        <div className="mt-4 flex items-start justify-between gap-3 whitespace-pre-line rounded-xl border border-line bg-panel-2/60 px-4 py-2.5 text-sm">
          <span>{carrierMsg}</span>
          <button type="button" onClick={() => setCarrierMsg(null)} className="cursor-pointer text-muted hover:text-ink" aria-label="×">
            ×
          </button>
        </div>
      )}

      {search && allRows.length === 0 && !anyLoading && (
        <p className="mt-6 rounded-xl border border-line bg-panel-2/60 px-4 py-2.5 text-sm text-muted">
          {t("admin.orders.noResults")}
        </p>
      )}

      <div
        className="mt-6 flex gap-2.5 overflow-x-auto pb-1"
        role="group"
        aria-label={t("admin.orders.filter")}
      >
        {STATUSES.map((status) => {
          const { count, money } = boardTotals[status];
          const active = boardFilter === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setBoardFilter((prev) => (prev === status ? null : status))}
              aria-pressed={active}
              className={cn(
                "flex shrink-0 flex-col gap-1 rounded-xl border px-4 py-3 text-start transition-colors cursor-pointer",
                active
                  ? "border-brand bg-brand/10 ring-2 ring-brand/30"
                  : "border-line bg-panel hover:border-brand/50",
              )}
            >
              <StatusBadge status={status} />
              <span className="text-lg font-semibold" dir="ltr">
                {count}
              </span>
              <Price value={money} className="text-xs text-muted" />
            </button>
          );
        })}
      </div>

      <div className="mt-4 space-y-4">
        {STATUSES.map((status, i) => {
          const result = results[i];
          const rows = byStatus[status];
          const isFiltered = boardFilter !== null;
          if (isFiltered && boardFilter !== status) return null;
          // With no board filter, an empty section (no matches at all, search
          // included) just clutters the desk — hide it. With a filter on,
          // always render the section, even empty, so the tap gives feedback.
          if (!isFiltered && rows.length === 0 && !anyLoading) return null;
          const isOpen = isFiltered ? true : open[status];
          const sectionIds = rows.map((o) => o.id);
          const sectionPicked = sectionIds.filter((id) => picked.has(id)).length;
          const allPicked = sectionIds.length > 0 && sectionPicked === sectionIds.length;
          return (
            <Panel key={status} className="overflow-hidden">
              <div className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4">
                {isOwner && isOpen && rows.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allPicked}
                    ref={(el) => {
                      if (el) el.indeterminate = sectionPicked > 0 && !allPicked;
                    }}
                    onChange={(e) => toggleMany(sectionIds, e.target.checked)}
                    aria-label={tx(tri("Tout sélectionner dans cette section", "Select all in this section", "تحديد الكل في هذا القسم"))}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setOpen((prev) => ({ ...prev, [status]: !prev[status] }))}
                  aria-expanded={isOpen}
                  aria-label={t("admin.orders.toggleSection")}
                  className="flex min-w-0 flex-1 items-center gap-3 text-start cursor-pointer"
                >
                  <ChevronDown
                    size={16}
                    className={cn("shrink-0 text-muted transition-transform", isOpen ? "rotate-0" : "-rotate-90 rtl:rotate-90")}
                  />
                  <StatusBadge status={status} />
                  <span className="text-sm text-muted">{rows.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void exportOrders(rows, status)}
                  disabled={rows.length === 0}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:border-brand hover:text-brand cursor-pointer disabled:pointer-events-none disabled:opacity-40"
                >
                  <Download size={13} />
                  {t("admin.orders.exportSection")}
                </button>
              </div>

              {isOpen && (
                <div className="border-t border-line">
                  {result.isLoading ? (
                    <p className="p-6 text-sm text-muted">{t("common.loading")}</p>
                  ) : rows.length === 0 ? (
                    <p className="p-6 text-sm text-muted">
                      {search ? t("admin.orders.noResults") : t("admin.orders.noneStatus")}
                    </p>
                  ) : (
                    <>
                      {(result.data?.length ?? 0) >= ORDERS_LIMIT && (
                        <p className="border-b border-line/60 bg-panel-2/40 px-5 py-2 text-xs text-muted">
                          <span dir="ltr">{ORDERS_LIMIT}</span> {t("admin.orders.truncated")}
                        </p>
                      )}
                      {/* Phones get cards, not a table — a 7-column table at
                          360px drags the whole admin page sideways. */}
                      <div className="grid gap-3 p-4 sm:hidden">
                        {rows.map((order) => (
                          <div
                            key={order.id}
                            className={cn(
                              "rounded-xl border bg-panel-2/40 p-4",
                              picked.has(order.id) ? "border-brand/70 ring-1 ring-brand/30" : "border-line",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              {isOwner && (
                                <input
                                  type="checkbox"
                                  checked={picked.has(order.id)}
                                  onChange={() => toggle(order.id)}
                                  aria-label={`${tx(tri("Sélectionner", "Select", "تحديد"))} ${order.order_number}`}
                                />
                              )}
                              <Link
                                to={`/admin/orders/${order.id}`}
                                className="min-w-0 flex-1 truncate font-medium text-brand hover:underline"
                                dir="ltr"
                              >
                                {order.order_number}
                              </Link>
                              <Price value={Number(order.total)} className="font-semibold" />
                            </div>
                            <p className="mt-1.5 text-sm">{order.customer_name}</p>
                            <p className="text-sm text-muted" dir="ltr">
                              {order.customer_phone}
                            </p>
                            <p className="text-sm text-muted">{order.wilaya}</p>
                            <ParcelChip order={order} />
                            <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/60 pt-2">
                              <span className="text-xs text-muted">{formatDate(order.created_at, lang)}</span>
                              <OrderStatusPicker
                                order={order}
                                onChange={(next) => updateStatus.mutate({ id: order.id, status: next })}
                                disabled={updateStatus.isPending}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="hidden overflow-x-auto sm:block">
                        <table className="min-w-[700px] w-full whitespace-nowrap text-sm">
                          <thead>
                            <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                              {isOwner && <th className="w-10 py-3 ps-5" aria-hidden />}
                              <th className="px-5 py-3 text-start">N°</th>
                              <th className="px-5 py-3 text-start">{t("admin.orders.customer")}</th>
                              <th className="px-5 py-3 text-start">{t("admin.orders.phone")}</th>
                              <th className="px-5 py-3 text-start">{t("checkout.wilaya")}</th>
                              <th className="px-5 py-3 text-start">{t("admin.orders.total")}</th>
                              <th className="px-5 py-3 text-start">{t("admin.orders.date")}</th>
                              <th className="px-5 py-3 text-start">{t("admin.orders.updateStatus")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((order) => (
                              <tr
                                key={order.id}
                                className={cn(
                                  "border-b border-line/60 last:border-0 hover:bg-panel-2/50",
                                  picked.has(order.id) && "bg-brand/8",
                                )}
                              >
                                {isOwner && (
                                  <td className="w-10 py-3 ps-5">
                                    <input
                                      type="checkbox"
                                      checked={picked.has(order.id)}
                                      onChange={() => toggle(order.id)}
                                      aria-label={`${tx(tri("Sélectionner", "Select", "تحديد"))} ${order.order_number}`}
                                    />
                                  </td>
                                )}
                                <td className="px-5 py-3">
                                  <Link
                                    to={`/admin/orders/${order.id}`}
                                    className="font-medium text-brand hover:underline"
                                    dir="ltr"
                                  >
                                    {order.order_number}
                                  </Link>
                                  <ParcelChip order={order} />
                                </td>
                                <td className="px-5 py-3">{order.customer_name}</td>
                                <td className="px-5 py-3" dir="ltr">
                                  {order.customer_phone}
                                </td>
                                <td className="px-5 py-3">{order.wilaya}</td>
                                <td className="px-5 py-3">
                                  <Price value={Number(order.total)} />
                                </td>
                                <td className="px-5 py-3 text-muted">{formatDate(order.created_at, lang)}</td>
                                <td className="px-5 py-3">
                                  <OrderStatusPicker
                                    order={order}
                                    onChange={(next) => updateStatus.mutate({ id: order.id, status: next })}
                                    disabled={updateStatus.isPending}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </Panel>
          );
        })}
      </div>

      {isOwner && selectedIds.length > 0 && (
        <div className="sticky bottom-4 z-20 mt-6 flex justify-center">
          <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-brand/40 bg-panel px-4 py-2.5 shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] sm:gap-3 sm:rounded-full sm:px-5">
            <span className="text-sm font-semibold">
              <span dir="ltr">{selectedIds.length}</span> {tx(tri("sélectionnée(s)", "selected", "محدد"))}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              <X size={15} />
              {tx(tri("Désélectionner", "Clear", "إلغاء التحديد"))}
            </Button>
            <Button size="sm" variant="danger" disabled={deleteSelected.isPending} onClick={confirmDeleteSelected}>
              <Trash2 size={15} />
              {deleteSelected.isPending
                ? t("admin.orders.deleting")
                : tx(tri("Supprimer la sélection", "Delete selected", "حذف المحدد"))}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Per-row status advance — lets a dispatcher move an order along the
 * pipeline without opening it. Restock on cancellation is a server-side
 * trigger (see 0003_functions.sql), so this needs no special case. */
function OrderStatusPicker({
  order,
  onChange,
  disabled,
}: {
  order: Order;
  onChange: (status: OrderStatus) => void;
  disabled: boolean;
}) {
  const { t } = useLanguage();
  return (
    <div className="w-36 shrink-0">
      <Select
        value={order.status}
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value as OrderStatus)}
        aria-label={t("admin.orders.updateStatus")}
      >
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {t(`admin.status.${status}`)}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** the parcel's state at ECOTRACK, under the order number */
function ParcelChip({ order }: { order: Order }) {
  const label = useCarrierStatusLabel();
  if (order.tracking) {
    return (
      <span className="mt-1 flex items-center gap-1.5 text-[0.75rem] text-muted">
        <Truck size={11} className="text-brand" />
        <span dir="ltr" className="font-mono">
          {order.tracking}
        </span>
        · {label(order.carrier_status)}
      </span>
    );
  }
  if (order.carrier_error) {
    return <span className="mt-1 block max-w-[16rem] truncate text-[0.75rem] text-red-400">{order.carrier_error}</span>;
  }
  return null;
}
