import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";
import { supabase } from "@/lib/supabase";

/**
 * The ECOTRACK edge function (supabase/functions/ecotrack). The token lives
 * in its secrets only; the browser just says which ORDER to act on.
 */

export interface SendResult {
  id: string;
  ok: boolean;
  tracking?: string;
  already?: boolean;
  /** the customer asked for a stop desk, ECOTRACK has none there: it goes to the door */
  deskFallback?: boolean;
  needsCommune?: boolean;
  wilaya?: string;
  city?: string;
  error?: string;
}

export interface FeeRow {
  wilaya: string;
  code: number | null;
  current: { home: number; office: number; active: boolean };
  next: { home: number; office: number; active: boolean };
  deskAvailable: boolean;
  served: boolean;
}

/** FunctionsHttpError keeps the body on `context`, not on `message` */
async function functionError(error: unknown): Promise<Error> {
  const context = (error as { context?: Response }).context;
  if (context) {
    try {
      const body = (await context.json()) as { error?: string; code?: string };
      return new Error(body.error ?? body.code ?? "ECOTRACK");
    } catch {
      /* fall through */
    }
  }
  return error instanceof Error ? error : new Error(String(error));
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("ecotrack", { body });
  if (error) throw await functionError(error);
  return data as T;
}

function useInvalidateOrders() {
  const queryClient = useQueryClient();
  return (ids: string[] = []) => {
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
    for (const id of ids) void queryClient.invalidateQueries({ queryKey: ["order", id] });
    void queryClient.invalidateQueries({ queryKey: ["products"] });
  };
}

export function useCarrierCheck(enabled: boolean) {
  return useQuery({
    queryKey: ["ecotrack-check"],
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: () => call<{ ok: boolean; message?: string }>({ action: "check" }),
  });
}

export function useSendToCarrier() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ ids, communes }: { ids: string[]; communes?: Record<string, string> }) =>
      call<{ results: SendResult[] }>({ action: "send", order_ids: ids, communes }),
    onSuccess: (_d, { ids }) => invalidate(ids),
  });
}

export function useShipParcels() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: (ids: string[]) => call<{ results: SendResult[] }>({ action: "ship", order_ids: ids }),
    onSuccess: (_d, ids) => invalidate(ids),
  });
}

export function useCancelParcel() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: (id: string) => call<{ ok: boolean; error?: string }>({ action: "cancel", order_id: id }),
    onSuccess: (_d, id) => invalidate([id]),
  });
}

export function useSyncParcels() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: (ids?: string[]) => call<{ updated: number }>({ action: "sync", order_ids: ids }),
    onSuccess: (_d, ids) => invalidate(ids ?? []),
  });
}

export function useCarrierCommunes(wilaya: string | null) {
  return useQuery({
    queryKey: ["ecotrack-communes", wilaya],
    enabled: Boolean(wilaya),
    staleTime: 60 * 60_000,
    queryFn: () => call<{ communes: { nom: string; desk: boolean }[] }>({ action: "communes", wilaya }),
  });
}

/** opens the parcel label (PDF) in a new tab */
export async function openParcelLabel(orderId: string): Promise<void> {
  // open first, synchronously with the click, or the popup blocker eats it
  const tab = window.open("", "_blank");
  const { data, error } = await supabase.functions.invoke("ecotrack", { body: { action: "label", order_id: orderId } });
  if (error || !(data instanceof Blob)) {
    tab?.close();
    throw error ? await functionError(error) : new Error("PDF");
  }
  const url = URL.createObjectURL(data);
  if (tab) tab.location.href = url;
  else window.location.href = url;
}

export function useFeesPreview() {
  return useMutation({ mutationFn: () => call<{ rows: FeeRow[] }>({ action: "fees_preview" }) });
}

export function useFeesApply() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (disableUnserved: boolean) => call<{ changed: number }>({ action: "fees_apply", disable_unserved: disableUnserved }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["delivery-prices"] }),
  });
}

/** ECOTRACK's status slug in the admin's language (the raw slug when unknown) */
export function useCarrierStatusLabel() {
  const { t } = useLanguage();
  return (slug: string | null | undefined): string => {
    if (!slug) return "";
    const label: string | undefined = t(`carrier.status.${slug}` as TranslationKey);
    return label ?? slug.replace(/_/g, " ");
  };
}
