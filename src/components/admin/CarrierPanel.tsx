import { useState } from "react";
import { FileText, RefreshCw, Send, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Field";
import {
  openParcelLabel,
  useCancelParcel,
  useCarrierCommunes,
  useSendToCarrier,
  useShipParcels,
  useCarrierStatusLabel,
  useSyncParcels,
} from "@/hooks/useCarrier";
import type { SendResult } from "@/hooks/useCarrier";
import { useLanguage } from "@/i18n/LanguageProvider";
import { formatDate } from "@/lib/format";
import type { Order } from "@/types/db";

/** The order's parcel at ECOTRACK: send it, follow it, print it, cancel it. */
export function CarrierPanel({ order }: { order: Order }) {
  const { t, lang } = useLanguage();
  const statusLabel = useCarrierStatusLabel();
  const send = useSendToCarrier();
  const ship = useShipParcels();
  const cancel = useCancelParcel();
  const sync = useSyncParcels();
  const [result, setResult] = useState<SendResult | null>(null);
  const [commune, setCommune] = useState("");
  const [labelBusy, setLabelBusy] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);
  const needsCommune = Boolean(result?.needsCommune);
  const { data: communes } = useCarrierCommunes(needsCommune ? order.wilaya : null);

  const doSend = (override?: string) =>
    send.mutate(
      { ids: [order.id], communes: override ? { [order.id]: override } : undefined },
      { onSuccess: (data) => setResult(data.results[0] ?? null) },
    );

  const shipped = order.carrier_status && order.carrier_status !== "prete_a_expedier";

  return (
    <Panel className="mt-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl">
          <Truck size={18} className="text-brand" />
          {t("carrier.title")}
        </h2>
        {order.tracking && (
          <Button size="sm" variant="ghost" disabled={sync.isPending} onClick={() => sync.mutate([order.id])}>
            <RefreshCw size={14} className={sync.isPending ? "animate-spin" : undefined} />
            {t("carrier.refresh")}
          </Button>
        )}
      </div>

      {!order.tracking ? (
        <div className="mt-4 space-y-3">
          {order.status !== "confirmed" ? (
            <p className="text-sm text-muted">{t("carrier.sendHint")}</p>
          ) : (
            <Button size="sm" disabled={send.isPending} onClick={() => doSend()}>
              <Send size={14} />
              {t("carrier.send")}
            </Button>
          )}

          {needsCommune && (
            <div className="space-y-2 rounded-xl border border-line bg-panel-2/50 p-4">
              <p className="text-sm">{t("carrier.pickCommune")}</p>
              <p className="text-xs text-muted">
                {order.wilaya} · {order.city}
              </p>
              <Select value={commune} onChange={(e) => setCommune(e.target.value)}>
                <option value="">—</option>
                {(communes?.communes ?? []).map((c) => (
                  <option key={c.nom} value={c.nom}>
                    {c.nom}
                    {c.desk ? " · desk" : ""}
                  </option>
                ))}
              </Select>
              <Button size="sm" disabled={!commune || send.isPending} onClick={() => doSend(commune)}>
                {t("carrier.retry")}
              </Button>
            </div>
          )}

          {result && !result.ok && !result.needsCommune && <p className="text-sm text-red-400">{result.error}</p>}
          {!result && order.carrier_error && (
            <p className="text-sm text-red-400">
              {t("carrier.lastError")} : {order.carrier_error}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wider text-muted">{t("carrier.tracking")}</dt>
              <dd className="mt-1 font-mono text-base" dir="ltr">
                {order.tracking}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-muted">{t("carrier.status")}</dt>
              <dd className="mt-1 font-medium">{statusLabel(order.carrier_status)}</dd>
              {order.carrier_note && <dd className="mt-0.5 text-xs text-muted">{order.carrier_note}</dd>}
              {order.carrier_synced_at && (
                <dd className="mt-0.5 text-xs text-muted">
                  {t("carrier.syncedAt")} {formatDate(order.carrier_synced_at, lang)}
                </dd>
              )}
            </div>
          </dl>
          {result?.deskFallback && <p className="text-sm text-amber-400">{t("carrier.deskFallback")}</p>}

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={labelBusy}
              onClick={() => {
                setLabelBusy(true);
                setLabelError(null);
                openParcelLabel(order.id)
                  .catch((e: unknown) => setLabelError(e instanceof Error ? e.message : String(e)))
                  .finally(() => setLabelBusy(false));
              }}
            >
              <FileText size={14} />
              {t("carrier.label")}
            </Button>
            {!shipped && (
              <Button size="sm" disabled={ship.isPending} onClick={() => ship.mutate([order.id])}>
                <Truck size={14} />
                {t("carrier.ship")}
              </Button>
            )}
            {!shipped && (
              <Button
                size="sm"
                variant="ghost"
                disabled={cancel.isPending}
                onClick={() => {
                  if (window.confirm(t("carrier.cancelConfirm"))) cancel.mutate(order.id);
                }}
              >
                <X size={14} />
                {t("carrier.cancel")}
              </Button>
            )}
          </div>
          {labelError && <p className="text-sm text-red-400">{labelError}</p>}
          {ship.data?.results.some((r) => !r.ok) && (
            <p className="text-sm text-red-400">{ship.data.results.find((r) => !r.ok)?.error}</p>
          )}
          {cancel.data && !cancel.data.ok && <p className="text-sm text-red-400">{cancel.data.error}</p>}
        </div>
      )}
    </Panel>
  );
}
