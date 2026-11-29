import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { formatPrice } from "@/lib/format";
import { useFeesApply, useFeesPreview } from "@/hooks/useCarrier";
import { Input } from "@/components/ui/Field";
import { useDeliveryPrices } from "@/hooks/useDeliveryPrices";
import { useLanguage } from "@/i18n/LanguageProvider";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { DeliveryPrice } from "@/types/db";

export function AdminDeliveryPrices() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const { data: prices } = useDeliveryPrices(false);

  const saveMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Record<string, unknown> }) => {
      const { error } = await supabase.from("delivery_prices").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["delivery-prices"] }),
  });

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl">{t("admin.nav.delivery")}</h1>
        <EcotrackImport />
      </div>
      <Panel className="mt-6 overflow-x-auto">
        <table className="min-w-[560px] w-full text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
              <th className="px-5 py-3 text-start">{t("admin.delivery.wilaya")}</th>
              <th className="w-36 px-5 py-3 text-start">{t("admin.delivery.home")}</th>
              <th className="w-36 px-5 py-3 text-start">{t("admin.delivery.office")}</th>
              <th className="w-24 px-5 py-3 text-start">{t("admin.delivery.active")}</th>
            </tr>
          </thead>
          <tbody>
            {(prices ?? []).map((price) => (
              <PriceRow
                // remount on a new server value (an import), so the inputs show it
                key={`${price.id}-${price.home_price}-${price.office_price}`}
                price={price}
                onSave={(id, patch, onRefused) =>
                  // per-call onError, so the row that was refused is the row
                  // that reverts — a shared handler could not know which
                  saveMutation.mutate({ id, patch }, { onError: onRefused })
                }
              />
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function PriceRow({
  price,
  onSave,
}: {
  price: DeliveryPrice;
  onSave: (id: string, patch: Record<string, unknown>, onRefused: () => void) => void;
}) {
  const { t } = useLanguage();
  const [home, setHome] = useState(() => String(price.home_price));
  const [office, setOffice] = useState(() => String(price.office_price));

  /**
   * These cells are the one place in the admin where a refused write is
   * actively misleading: the number you typed just sits there, looking saved,
   * while the database still holds the old one. So a refusal puts the server's
   * values back on screen — the toast says it failed, the row proves it.
   */
  const revert = () => {
    setHome(String(price.home_price));
    setOffice(String(price.office_price));
  };

  const commit = () => {
    const homeNum = Number(home);
    const officeNum = Number(office);
    if (!Number.isFinite(homeNum) || !Number.isFinite(officeNum) || homeNum < 0 || officeNum < 0) {
      revert();
      return;
    }
    if (homeNum === Number(price.home_price) && officeNum === Number(price.office_price)) return;
    onSave(price.id, { home_price: homeNum, office_price: officeNum }, revert);
  };

  return (
    <tr className={cn("border-b border-line/60 last:border-0", !price.active && "opacity-45")}>
      <td className="px-5 py-2.5 font-medium">{price.wilaya}</td>
      <td className="px-5 py-2.5">
        <Input
          type="number"
          min="0"
          className="w-28"
          value={home}
          onChange={(e) => setHome(e.target.value)}
          onBlur={commit}
          aria-label={`${price.wilaya} ${t("admin.delivery.home")}`}
        />
      </td>
      <td className="px-5 py-2.5">
        <Input
          type="number"
          min="0"
          className="w-28"
          value={office}
          onChange={(e) => setOffice(e.target.value)}
          onBlur={commit}
          aria-label={`${price.wilaya} ${t("admin.delivery.office")}`}
        />
      </td>
      <td className="px-5 py-2.5">
        <input
          type="checkbox"
          checked={price.active}
          // the checkbox reads `price.active` straight from the query, so a
          // refused toggle un-ticks itself on the next render — no revert needed
          onChange={(e) => onSave(price.id, { active: e.target.checked }, () => {})}
          className="h-4 w-4 cursor-pointer accent-[rgb(var(--c-brand))]"
          aria-label={`${price.wilaya} ${t("admin.delivery.active")}`}
        />
      </td>
    </tr>
  );
}

/** Pull the fee grid from the ECOTRACK account, show the differences, apply on demand. */
function EcotrackImport() {
  const { t } = useLanguage();
  const preview = useFeesPreview();
  const apply = useFeesApply();
  const [disableUnserved, setDisableUnserved] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const rows = preview.data?.rows ?? null;
  const changes = (rows ?? []).filter(
    (r) =>
      (r.served || disableUnserved) &&
      (r.current.home !== r.next.home || r.current.office !== r.next.office || r.current.active !== r.next.active),
  );

  if (!rows) {
    return (
      <div className="flex flex-col items-end gap-1">
        <Button size="sm" variant="outline" disabled={preview.isPending} onClick={() => preview.mutate()}>
          <Download size={15} />
          {t("carrier.importFees")}
        </Button>
        {preview.error && <p className="text-xs text-red-400">{preview.error.message}</p>}
      </div>
    );
  }

  return (
    <Panel className="mt-4 w-full p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{t("carrier.importTitle")}</h2>
          <p className="mt-1 text-xs text-muted">{t("carrier.importHint")}</p>
        </div>
        <button type="button" onClick={() => preview.reset()} className="cursor-pointer text-sm text-muted hover:text-ink">
          ×
        </button>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={disableUnserved}
          onChange={(e) => setDisableUnserved(e.target.checked)}
          className="h-4 w-4 cursor-pointer accent-[rgb(var(--c-brand))]"
        />
        {t("carrier.importDisable")} ({rows.filter((r) => !r.served).length})
      </label>
      {changes.length === 0 ? (
        <p className="mt-4 text-sm text-muted">{done ?? t("carrier.importNone")}</p>
      ) : (
        <>
          <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <tbody>
                {changes.map((r) => (
                  <tr key={r.wilaya} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-2 font-medium">{r.wilaya}</td>
                    <td className="px-4 py-2 text-muted" dir="ltr">
                      {formatPrice(r.current.home)} / {formatPrice(r.current.office)}
                    </td>
                    <td className="px-4 py-2" dir="ltr">
                      → {formatPrice(r.next.home)} / {formatPrice(r.next.office)}
                    </td>
                    <td className="px-4 py-2 text-xs text-muted">
                      {!r.served ? t("carrier.notServed") : !r.deskAvailable ? t("carrier.noDesk") : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            size="sm"
            className="mt-4"
            disabled={apply.isPending}
            onClick={() =>
              apply.mutate(disableUnserved, {
                onSuccess: ({ changed }) => {
                  setDone(t("carrier.importChanged").replace("{n}", String(changed)));
                  preview.mutate();
                },
              })
            }
          >
            {t("carrier.importApply")} ({changes.length})
          </Button>
        </>
      )}
    </Panel>
  );
}
