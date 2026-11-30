import { useState } from "react";
import { CheckCircle2, CircleAlert, ServerCog } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { tri, useTx } from "@/components/admin/pageBuilder/editorI18n";
import { useSetCapiToken } from "@/hooks/useMetaPixels";
import type { CapiStatus } from "@/hooks/useMetaPixels";
import { cn } from "@/lib/utils";

/**
 * The Conversions API block of one pixel card: paste the access token from
 * Events Manager once; it is stored server-side and never shown again.
 */
export function CapiPanel({ pixelId, status }: { pixelId: string; status: CapiStatus | undefined }) {
  const tx = useTx();
  const setToken = useSetCapiToken();
  const [token, setTokenDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const connected = Boolean(status?.has_token);
  const showForm = !connected || editing;

  const save = () => {
    const value = token.trim();
    if (value.length < 20) return;
    setToken.mutate(
      { pixel: pixelId, token: value },
      {
        onSuccess: () => {
          setTokenDraft("");
          setEditing(false);
        },
      },
    );
  };

  return (
    <div className="mt-4 rounded-2xl border border-line bg-bg/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <ServerCog size={16} className="text-brand" />
          {tx(tri("API Conversions (côté serveur)", "Conversions API (server-side)", "واجهة التحويلات (من الخادم)"))}
        </p>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-semibold",
            connected ? "bg-emerald-950 text-emerald-300" : "bg-panel-2 text-muted",
          )}
        >
          {connected ? tx(tri("Connectée", "Connected", "متصلة")) : tx(tri("Non connectée", "Not connected", "غير متصلة"))}
        </span>
      </div>

      {connected && status && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>
            {tx(tri("Achats envoyés (24 h)", "Purchases sent (24 h)", "مشتريات مرسلة (24 سا)"))} : <b className="text-ink">{status.sent_24h}</b>
          </span>
          {status.failed_24h > 0 && (
            <span className="text-red-400">
              {tx(tri("échecs", "failed", "فشل"))} : {status.failed_24h}
            </span>
          )}
          {status.last_sent_at && (
            <span className={cn("flex items-center gap-1", status.last_ok === false ? "text-red-400" : "text-emerald-300")}>
              {status.last_ok === false ? <CircleAlert size={13} /> : <CheckCircle2 size={13} />}
              {status.last_ok === false
                ? `${tx(tri("Dernier envoi refusé", "Last send refused", "رُفض آخر إرسال"))} : ${status.last_detail ?? ""}`
                : tx(tri("Dernier envoi accepté par Meta", "Last send accepted by Meta", "قبلت Meta آخر إرسال"))}
            </span>
          )}
        </p>
      )}

      {showForm ? (
        <div className="mt-3">
          <p className="text-xs text-muted">
            {tx(
              tri(
                "Gestionnaire d'événements → ce pixel → Paramètres → API Conversions → « Générer un token d'accès ». Collez-le ici : il est gardé sur le serveur et ne sera plus jamais affiché.",
                "Events Manager → this pixel → Settings → Conversions API → “Generate access token”. Paste it here: it is kept on the server and never shown again.",
                "مدير الأحداث ← هذا البكسل ← الإعدادات ← واجهة التحويلات ← «إنشاء رمز وصول». الصقه هنا: يُحفظ على الخادم ولن يظهر مرة أخرى.",
              ),
            )}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <div className="min-w-0 flex-1 basis-64">
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
                value={token}
                onChange={(e) => setTokenDraft(e.target.value)}
                placeholder="EAAG…"
                aria-label={tx(tri("Token d'accès", "Access token", "رمز الوصول"))}
              />
            </div>
            <Button size="sm" onClick={save} disabled={token.trim().length < 20 || setToken.isPending}>
              {tx(tri("Enregistrer le token", "Save token", "حفظ الرمز"))}
            </Button>
            {editing && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                {tx(tri("Annuler", "Cancel", "إلغاء"))}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {tx(tri("Remplacer le token", "Replace token", "استبدال الرمز"))}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (confirm(tx(tri("Déconnecter l'API Conversions de ce pixel ?", "Disconnect the Conversions API from this pixel?", "فصل واجهة التحويلات عن هذا البكسل؟"))))
                setToken.mutate({ pixel: pixelId, token: "" });
            }}
          >
            {tx(tri("Déconnecter", "Disconnect", "فصل"))}
          </Button>
        </div>
      )}
    </div>
  );
}
