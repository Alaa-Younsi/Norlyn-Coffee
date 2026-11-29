// ECOTRACK delivery integration. Runs server-side so the API token never
// reaches the browser: it lives in the function's secrets only.
//
//   supabase secrets set ECOTRACK_TOKEN=… ECOTRACK_URL=https://<account>.ecotrack.dz
//   supabase functions deploy ecotrack
//
// The caller must be an active staff account: "orders" for parcels,
// "delivery" for importing the fee grid (owners have both). Every action
// re-reads the order from the database — nothing about a parcel (amount,
// phone, address) is taken from the browser.
//
// Deno runtime — outside the Vite app's tsconfig/eslint (see create-worker).
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  candidateCodes,
  createParams,
  isFinal,
  matchCommune,
  norm,
  orderStatusFor,
  wilayaCodes,
  type EcoCommune,
  type ItemRow,
  type OrderRow,
} from "./logic.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const BASE = (Deno.env.get("ECOTRACK_URL") ?? "").replace(/\/+$/, "");
const TOKEN = Deno.env.get("ECOTRACK_TOKEN") ?? "";

type Json = Record<string, unknown>;

/** One ECOTRACK call. Business errors come back as HTTP 200 + success:false. */
async function eco(method: "GET" | "POST" | "DELETE", path: string, query: Record<string, string | string[]> = {}, body?: unknown) {
  const url = new URL(`${BASE}/api/v1/${path}`);
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

async function ecoJson(method: "GET" | "POST" | "DELETE", path: string, query: Record<string, string | string[]> = {}, body?: unknown) {
  const res = await eco(method, path, query, body);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // validate/token answers with single quotes — keep the raw text
    data = { raw: text };
  }
  return { status: res.status, data: data as Json };
}

/** a readable message out of any ECOTRACK error shape */
function ecoError(status: number, data: Json): string {
  if (status === 429) return "ECOTRACK: trop de requêtes, réessayez dans une minute.";
  if (data?.errors && typeof data.errors === "object") {
    return Object.entries(data.errors as Record<string, string[]>)
      .map(([field, msgs]) => `${field}: ${(msgs ?? []).join(" ")}`)
      .join(" · ");
  }
  if (typeof data?.message === "string") return data.message;
  return `ECOTRACK HTTP ${status}`;
}

// --------------------------------------------------------------- communes
const communeCache = new Map<number, EcoCommune[]>();
async function communesOf(code: number): Promise<EcoCommune[]> {
  const hit = communeCache.get(code);
  if (hit) return hit;
  const { data } = await ecoJson("GET", "get/communes", { wilaya_id: String(code) });
  const list = (Array.isArray(data) ? data : Object.values(data ?? {})) as EcoCommune[];
  const clean = list.filter((c) => c && typeof c.nom === "string");
  communeCache.set(code, clean);
  return clean;
}

/** our wilaya + commune → the ECOTRACK commune (trying a 59–69 wilaya's parent too) */
async function resolveCommune(wilaya: string, commune: string, override?: string) {
  for (const code of candidateCodes(wilaya)) {
    const list = await communesOf(code);
    if (!list.length) continue;
    if (override) {
      const exact = list.find((c) => norm(c.nom) === norm(override));
      if (exact) return exact;
      continue;
    }
    const hit = matchCommune(commune, list);
    if (hit) return hit;
  }
  return null;
}

// ------------------------------------------------------------------ actions
type Admin = ReturnType<typeof createClient>;

async function loadOrder(db: Admin, id: string) {
  const { data, error } = await db
    .from("orders")
    .select("id, order_number, customer_name, customer_phone, wilaya, city, address, notes, total, delivery_type, status, tracking, carrier_status, order_items(name_fr, quantity, pack_contents)")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data as OrderRow & { status: string; tracking: string | null; carrier_status: string | null; order_items: ItemRow[] };
}

async function sendOne(db: Admin, id: string, override?: string) {
  const order = await loadOrder(db, id);
  if (!order) return { id, ok: false, error: "Commande introuvable." };
  if (order.tracking) return { id, ok: true, tracking: order.tracking, already: true };
  if (order.status !== "confirmed") return { id, ok: false, error: "Confirmez la commande avant de l'envoyer au livreur." };
  if (!wilayaCodes(order.wilaya)) return { id, ok: false, error: `Wilaya inconnue : ${order.wilaya}` };

  const commune = await resolveCommune(order.wilaya, order.city, override);
  if (!commune) {
    return { id, ok: false, needsCommune: true, wilaya: order.wilaya, city: order.city, error: `Commune « ${order.city} » introuvable chez ECOTRACK — choisissez-la dans la liste.` };
  }
  // stop desk only where ECOTRACK has one; otherwise the parcel goes to the door
  const wantsDesk = order.delivery_type === "office";
  const stopDesk = wantsDesk && Number(commune.has_stop_desk ?? 0) === 1;
  const params = createParams(order, order.order_items ?? [], commune, stopDesk);

  const { status, data } = await ecoJson("POST", "create/order", params);
  if (status === 200 && data?.success === true && typeof data.tracking === "string") {
    await db
      .from("orders")
      .update({
        carrier: "ecotrack",
        tracking: data.tracking,
        carrier_status: "prete_a_expedier",
        carrier_error: null,
        carrier_sent_at: new Date().toISOString(),
      })
      .eq("id", id);
    return { id, ok: true, tracking: data.tracking, deskFallback: wantsDesk && !stopDesk };
  }
  const error = ecoError(status, data);
  await db.from("orders").update({ carrier_error: error.slice(0, 500) }).eq("id", id);
  return { id, ok: false, error };
}

async function sync(db: Admin, ids?: string[]) {
  let q = db
    .from("orders")
    .select("id, status, tracking, carrier_status")
    .not("tracking", "is", null)
    .order("carrier_synced_at", { ascending: true, nullsFirst: true })
    .limit(100);
  if (ids?.length) q = q.in("id", ids);
  const { data: rows } = await q;
  const open = (rows ?? []).filter((r) => !isFinal(r.carrier_status as string | null)) as { id: string; status: string; tracking: string }[];
  if (!open.length) return { updated: 0 };

  const { status, data } = await ecoJson("GET", "get/orders/status", {
    api_token: TOKEN,
    trackings: open.map((r) => r.tracking).join(","),
    status: "all",
  });
  if (status !== 200 || !data?.data || typeof data.data !== "object") throw new Error(ecoError(status, data));
  const byTracking = data.data as Record<string, { status?: string; activity?: { reason?: string; date?: string; time?: string }[] }>;

  let updated = 0;
  const now = new Date().toISOString();
  for (const row of open) {
    const info = byTracking[row.tracking];
    if (!info?.status) continue;
    const last = (info.activity ?? []).at(-1);
    const patch: Json = {
      carrier_status: info.status,
      carrier_note: last?.reason ? `${last.reason}${last.date ? ` (${last.date}${last.time ? ` ${last.time}` : ""})` : ""}`.slice(0, 300) : null,
      carrier_synced_at: now,
    };
    const next = orderStatusFor(info.status);
    // never walk an order backwards (a delivered order stays delivered)
    const rank: Record<string, number> = { pending: 0, confirmed: 1, shipped: 2, delivered: 3, cancelled: 3 };
    if (next && (rank[next] ?? 0) > (rank[row.status] ?? 0)) patch.status = next;
    await db.from("orders").update(patch).eq("id", row.id);
    updated++;
  }
  return { updated };
}

async function feesPreview(db: Admin) {
  const { status, data } = await ecoJson("GET", "get/fees");
  const grid = (data?.livraison ?? null) as { wilaya_id: number; tarif: string; tarif_stopdesk: string }[] | null;
  if (status !== 200 || !Array.isArray(grid)) throw new Error(ecoError(status, data));
  const byCode = new Map(grid.map((g) => [Number(g.wilaya_id), g]));
  const { data: rows } = await db.from("delivery_prices").select("wilaya, home_price, office_price, active").order("wilaya");
  return (rows ?? []).map((r) => {
    const codes = candidateCodes(r.wilaya as string);
    const fee = codes.map((c) => byCode.get(c)).find(Boolean);
    const home = fee ? Number(fee.tarif) : 0;
    const desk = fee ? Number(fee.tarif_stopdesk) : 0;
    return {
      wilaya: r.wilaya,
      code: codes[0] ?? null,
      current: { home: Number(r.home_price), office: Number(r.office_price), active: Boolean(r.active) },
      // no stop desk there: the "bureau" option keeps the home price (the parcel goes to the door)
      next: fee && home > 0 ? { home, office: desk > 0 ? desk : home, active: true } : { home: Number(r.home_price), office: Number(r.office_price), active: false },
      deskAvailable: desk > 0,
      served: Boolean(fee && home > 0),
    };
  });
}

// ------------------------------------------------------------------- server
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ code: "method_not_allowed" }, 405);
  if (!BASE || !TOKEN) return json({ code: "not_configured", error: "ECOTRACK_URL / ECOTRACK_TOKEN manquants dans les secrets Supabase." }, 500);

  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });

  // 1. who is calling, and may they?
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  if (!jwt) return json({ code: "unauthorized" }, 401);
  const { data: userData } = await db.auth.getUser(jwt);
  if (!userData?.user) return json({ code: "unauthorized" }, 401);
  const { data: profile } = await db
    .from("admin_profiles")
    .select("is_owner, active, sections")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (!profile?.active) return json({ code: "forbidden" }, 403);
  const can = (section: string) => profile.is_owner || (profile.sections as string[] | null)?.includes(section);

  let body: Json;
  try {
    body = await req.json();
  } catch {
    return json({ code: "bad_request" }, 400);
  }
  const action = String(body.action ?? "");
  const ids = Array.isArray(body.order_ids) ? body.order_ids.filter((x): x is string => typeof x === "string").slice(0, 25) : [];
  const orderId = typeof body.order_id === "string" ? body.order_id : "";

  try {
    if (action.startsWith("fees")) {
      if (!can("delivery")) return json({ code: "forbidden" }, 403);
    } else if (action !== "check" && !can("orders")) {
      return json({ code: "forbidden" }, 403);
    }

    switch (action) {
      case "check": {
        const { data } = await ecoJson("GET", "validate/token", { api_token: TOKEN });
        const text = JSON.stringify(data);
        return json({ ok: /VALID_TOKEN/.test(text) && !/INVALID_TOKEN/.test(text), message: /TOKEN_NOT_ALLOWED/.test(text) ? "API non activée sur ce compte ECOTRACK." : undefined });
      }

      case "send": {
        const overrides = (body.communes && typeof body.communes === "object" ? body.communes : {}) as Record<string, string>;
        const results = [];
        for (const id of ids) results.push(await sendOne(db, id, typeof overrides[id] === "string" ? overrides[id] : undefined));
        return json({ results });
      }

      case "communes": {
        const wilaya = String(body.wilaya ?? "");
        const out: { nom: string; desk: boolean }[] = [];
        for (const code of candidateCodes(wilaya)) {
          for (const c of await communesOf(code)) {
            if (c.is_active === undefined || Number(c.is_active) === 1) out.push({ nom: c.nom, desk: Number(c.has_stop_desk ?? 0) === 1 });
          }
          if (out.length) break;
        }
        return json({ communes: out.sort((a, b) => a.nom.localeCompare(b.nom)) });
      }

      case "ship": {
        // validate + ask ECOTRACK to come and collect the parcel
        const results = [];
        for (const id of ids) {
          const order = await loadOrder(db, id);
          if (!order?.tracking) {
            results.push({ id, ok: false, error: "Pas encore envoyée au livreur." });
            continue;
          }
          const { status, data } = await ecoJson("POST", "valid/order", { tracking: order.tracking, ask_collection: "1" });
          if (status === 200 && data?.success === true) {
            const patch: Json = { carrier_status: "en_ramassage", carrier_error: null };
            if (order.status === "confirmed") patch.status = "shipped";
            await db.from("orders").update(patch).eq("id", id);
            results.push({ id, ok: true });
          } else {
            results.push({ id, ok: false, error: ecoError(status, data) });
          }
        }
        return json({ results });
      }

      case "cancel": {
        const order = await loadOrder(db, orderId);
        if (!order?.tracking) return json({ ok: false, error: "Aucun colis à annuler." });
        const { status, data } = await ecoJson("DELETE", "delete/order", { tracking: order.tracking });
        if (status === 200 && data?.success === true) {
          await db
            .from("orders")
            .update({ carrier: null, tracking: null, carrier_status: null, carrier_note: null, carrier_error: null, carrier_sent_at: null, carrier_synced_at: null })
            .eq("id", orderId);
          return json({ ok: true });
        }
        return json({ ok: false, error: ecoError(status, data) });
      }

      case "label": {
        const order = await loadOrder(db, orderId);
        if (!order?.tracking) return json({ code: "no_tracking" }, 404);
        const res = await eco("GET", "get/order/label", { tracking: order.tracking });
        if (!res.ok || !(res.headers.get("content-type") ?? "").includes("pdf")) {
          return json({ code: "label_failed", error: `ECOTRACK HTTP ${res.status}` }, 502);
        }
        return new Response(await res.arrayBuffer(), {
          headers: { ...CORS, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${order.tracking}.pdf"` },
        });
      }

      case "sync":
        return json(await sync(db, ids.length ? ids : undefined));

      case "fees_preview":
        return json({ rows: await feesPreview(db) });

      case "fees_apply": {
        // recomputed here, never taken from the browser
        const rows = await feesPreview(db);
        // wilayas ECOTRACK doesn't serve are switched off only when asked to
        const disableUnserved = body.disable_unserved === true;
        let changed = 0;
        for (const r of rows) {
          if (!r.served && !disableUnserved) continue;
          if (r.current.home === r.next.home && r.current.office === r.next.office && r.current.active === r.next.active) continue;
          await db
            .from("delivery_prices")
            .update({ home_price: r.next.home, office_price: r.next.office, active: r.next.active })
            .eq("wilaya", r.wilaya);
          changed++;
        }
        return json({ changed });
      }

      default:
        return json({ code: "unknown_action" }, 400);
    }
  } catch (e) {
    return json({ code: "ecotrack_error", error: e instanceof Error ? e.message : String(e) }, 502);
  }
});
