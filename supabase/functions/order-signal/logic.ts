// Pure helpers for the Conversions API Purchase (no Deno / network here, so
// tests/capi.test.ts runs them under Bun). Normalisation follows Meta's
// customer-information rules: trimmed, lowercased, then SHA-256 hex.

export interface SignalOrder {
  order_number: string;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  wilaya: string;
  city: string;
  total: number | string;
  items: { name_fr: string; price: number | string; quantity: number }[];
}

export interface SignalContext {
  fbp?: string | null;
  fbc?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  sourceUrl?: string | null;
  currency: string;
  testEventCode?: string | null;
}

/** Algerian numbers → E.164 digits without "+": 0698… / +213698… / 00213698… → 213698… */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("213")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  // mobiles 5/6/7 + 8 digits; landlines 2/3/4 + 7–8 digits
  if (!/^[2-7]\d{7,8}$/.test(d)) return null;
  return `213${d}`;
}

/** lowercase, accents and punctuation removed, no spaces — Meta's rule for ct/st */
export function normalizePlace(raw: string): string | null {
  const s = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
  return s || null;
}

/** first word = first name, the rest = last name; lowercased, trimmed */
export function splitName(raw: string): { fn: string | null; ln: string | null } {
  const parts = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { fn: null, ln: null };
  return { fn: parts[0], ln: parts.length > 1 ? parts.slice(1).join(" ") : null };
}

/** fbp/fbc arrive from a browser: accept only Meta's own shape */
export function cleanClickId(v: string | null | undefined): string | null {
  if (!v) return null;
  return /^fb\.\d\.\d{10,16}\.[A-Za-z0-9_\-.]{1,500}$/.test(v) ? v : null;
}

export async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** the Purchase event, built from the order row (never from browser numbers) */
export async function buildPurchase(order: SignalOrder, ctx: SignalContext, nowSec: number) {
  const phone = normalizePhone(order.customer_phone);
  const { fn, ln } = splitName(order.customer_name);
  const city = normalizePlace(order.city);
  const state = normalizePlace(order.wilaya);
  const hashed = async (v: string | null) => (v ? [await sha256(v)] : undefined);

  const userData: Record<string, unknown> = {
    ph: await hashed(phone),
    external_id: await hashed(phone),
    fn: await hashed(fn),
    ln: await hashed(ln),
    ct: await hashed(city),
    st: await hashed(state),
    country: [await sha256("dz")],
    client_ip_address: ctx.ip || undefined,
    client_user_agent: ctx.userAgent || undefined,
    fbp: cleanClickId(ctx.fbp) ?? undefined,
    fbc: cleanClickId(ctx.fbc) ?? undefined,
  };
  for (const k of Object.keys(userData)) if (userData[k] === undefined) delete userData[k];

  // Meta refuses events from the future or older than 7 days
  const created = Math.floor(new Date(order.created_at).getTime() / 1000);
  const eventTime = Number.isFinite(created) ? Math.min(created, nowSec) : nowSec;

  const event: Record<string, unknown> = {
    event_name: "Purchase",
    event_time: eventTime,
    // the browser pixel sends the same id: Meta keeps one of the two
    event_id: order.order_number,
    action_source: "website",
    user_data: userData,
    custom_data: {
      currency: ctx.currency || "DZD",
      // the same figure the browser reports (the order total)
      value: Number(order.total),
      // the same ids the browser sends (product names), so both events match
      content_ids: order.items.map((i) => i.name_fr),
      contents: order.items.map((i) => ({ id: i.name_fr, quantity: i.quantity, item_price: Number(i.price) })),
      content_type: "product",
      num_items: order.items.reduce((s, i) => s + i.quantity, 0),
      order_id: order.order_number,
    },
  };
  if (ctx.sourceUrl && /^https:\/\//.test(ctx.sourceUrl)) event.event_source_url = ctx.sourceUrl.slice(0, 500);

  const body: Record<string, unknown> = { data: [event] };
  if (ctx.testEventCode) body.test_event_code = ctx.testEventCode;
  return body;
}
