// order-signal — the server-side half of the Meta Purchase (Conversions API).
//
// Called by the shopper's browser from the order confirmation page with only
// the order NUMBER plus Meta's browser cookies (fbp / fbc). Everything Meta
// receives about the sale — value, products, hashed phone / name / wilaya —
// is read here from the database, never taken from the request.
//
// Safe to call by anyone, any number of times:
//   • only orders placed in the last 2 hours are reported;
//   • a (order, pixel) row is claimed in meta_capi_log BEFORE sending, so each
//     order goes to each pixel at most once;
//   • the access tokens never leave the server (meta_capi_tokens has no
//     readable policy).
//
// Pixel choice: the browser says which pixels the confirmation page matched
// (the page-targeting rules live in the storefront); this function keeps only
// those that are active, have Purchase on, and have a token.

import { createClient } from "npm:@supabase/supabase-js@2";
import { buildPurchase } from "./logic.ts";
import type { SignalOrder } from "./logic.ts";

const GRAPH = "https://graph.facebook.com/v23.0";
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ code: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ code: "bad_request" }, 400);
  }
  const orderNumber = str(body.order_number, 40);
  const pixelIds = Array.isArray(body.pixel_ids)
    ? body.pixel_ids.filter((x): x is string => typeof x === "string" && /^\d{6,20}$/.test(x)).slice(0, 10)
    : [];
  if (!orderNumber || pixelIds.length === 0) return json({ sent: 0 });

  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });

  const { data: order } = await db
    .from("orders")
    .select("id, order_number, created_at, customer_name, customer_phone, wilaya, city, total, order_items(name_fr, price, quantity)")
    .eq("order_number", orderNumber)
    .maybeSingle();
  // unknown or old orders: answer the same as "nothing to do" (no probing)
  if (!order || Date.now() - new Date(order.created_at).getTime() > MAX_AGE_MS) return json({ sent: 0 });

  const { data: pixels } = await db
    .from("meta_pixels")
    .select("id, pixel_id, events, currency, test_event_code, meta_capi_tokens(token)")
    .eq("active", true)
    .in("pixel_id", pixelIds);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const userAgent = req.headers.get("user-agent");
  const signalOrder: SignalOrder = {
    ...order,
    items: (order.order_items ?? []) as SignalOrder["items"],
  };

  let sent = 0;
  for (const pixel of pixels ?? []) {
    const events = (pixel.events ?? {}) as Record<string, boolean>;
    if (events.purchase === false) continue;
    const tokenRow = Array.isArray(pixel.meta_capi_tokens) ? pixel.meta_capi_tokens[0] : pixel.meta_capi_tokens;
    const token = (tokenRow as { token?: string } | null)?.token;
    if (!token) continue;

    // claim (order, pixel) first: a second call finds the row and stops here
    const { error: claimError } = await db.from("meta_capi_log").insert({ order_id: order.id, pixel: pixel.id });
    if (claimError) continue;

    let ok = false;
    let detail = "";
    try {
      const payload = await buildPurchase(
        signalOrder,
        {
          fbp: str(body.fbp, 600),
          fbc: str(body.fbc, 600),
          ip,
          userAgent,
          sourceUrl: str(body.event_source_url, 500),
          currency: pixel.currency || "DZD",
          testEventCode: pixel.test_event_code,
        },
        Math.floor(Date.now() / 1000),
      );
      const res = await fetch(`${GRAPH}/${pixel.pixel_id}/events?access_token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      ok = res.ok && Number(out?.events_received ?? 0) > 0;
      detail = ok ? `events_received=${out.events_received}` : String(out?.error?.message ?? `HTTP ${res.status}`).slice(0, 300);
    } catch (e) {
      detail = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    }
    await db.from("meta_capi_log").update({ ok, detail }).eq("order_id", order.id).eq("pixel", pixel.id);
    if (ok) sent++;
  }
  return json({ sent });
});
