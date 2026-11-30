/**
 * The Conversions API Purchase (supabase/functions/order-signal/logic.ts):
 * Meta's normalisation rules, and that the server event matches the browser
 * one (same event id, value and content ids) so Meta counts the sale once.
 */
import { describe, expect, test } from "bun:test";
import { buildPurchase, cleanClickId, normalizePhone, normalizePlace, sha256, splitName } from "../supabase/functions/order-signal/logic.ts";

describe("customer details are normalised the way Meta asks", () => {
  test("Algerian phones become 213 + number", () => {
    expect(normalizePhone("0698236364")).toBe("213698236364");
    expect(normalizePhone("+213 698 23 63 64")).toBe("213698236364");
    expect(normalizePhone("00213698236364")).toBe("213698236364");
    expect(normalizePhone("021 23 45 67")).toBe("21321234567");
    expect(normalizePhone("123")).toBeNull();
  });
  test("places: lowercase, no accents, spaces or punctuation", () => {
    expect(normalizePlace("Aïn Témouchent")).toBe("aintemouchent");
    expect(normalizePlace("Bordj Bou Arréridj")).toBe("bordjbouarreridj");
    expect(normalizePlace("  ")).toBeNull();
  });
  test("names: first word / the rest", () => {
    expect(splitName("Beskri Oussama")).toEqual({ fn: "beskri", ln: "oussama" });
    expect(splitName("Alaa Younsi Ben")).toEqual({ fn: "alaa", ln: "younsi ben" });
    expect(splitName("Amina")).toEqual({ fn: "amina", ln: null });
  });
  test("click ids from the browser are accepted only in Meta's own shape", () => {
    expect(cleanClickId("fb.1.1732900000000.IwAR123abc")).toBe("fb.1.1732900000000.IwAR123abc");
    expect(cleanClickId("<script>")).toBeNull();
    expect(cleanClickId(null)).toBeNull();
  });
});

describe("the server Purchase matches the browser one", () => {
  const order = {
    order_number: "NRL-20261130-ABC123",
    created_at: "2026-11-30T10:00:00Z",
    customer_name: "Beskri Oussama",
    customer_phone: "0698236364",
    wilaya: "Tipaza",
    city: "Koléa",
    total: "3930.00",
    items: [
      { name_fr: "Mix Moriva — 8", price: "3480.00", quantity: 1 },
    ],
  };
  const now = Math.floor(new Date("2026-11-30T10:05:00Z").getTime() / 1000);

  test("same event id, value and content ids as the browser pixel; details hashed", async () => {
    const body = await buildPurchase(order, { currency: "DZD", fbc: "fb.1.1732900000000.IwAR1", fbp: "fb.1.1732900000000.123456", ip: "1.2.3.4", userAgent: "UA", sourceUrl: "https://norlyncoffee.com/order/x" }, now);
    type Ev = { event_name: string; event_id: string; action_source: string; event_time: number; custom_data: { value: number; currency: string; content_ids: string[] }; user_data: Record<string, unknown> };
    const [event] = body.data as Ev[];
    expect(event.event_name).toBe("Purchase");
    expect(event.event_id).toBe(order.order_number);
    expect(event.action_source).toBe("website");
    expect(event.event_time).toBe(Math.floor(new Date(order.created_at).getTime() / 1000));
    expect(event.custom_data.value).toBe(3930);
    expect(event.custom_data.currency).toBe("DZD");
    expect(event.custom_data.content_ids).toEqual(["Mix Moriva — 8"]);
    expect(event.user_data.ph).toEqual([await sha256("213698236364")]);
    expect(event.user_data.ct).toEqual([await sha256("kolea")]);
    expect(event.user_data.country).toEqual([await sha256("dz")]);
    expect(event.user_data.fbc).toBe("fb.1.1732900000000.IwAR1");
    // raw personal data never leaves in clear
    expect(JSON.stringify(body)).not.toContain("0698236364");
    expect(JSON.stringify(body)).not.toContain("Beskri");
    expect(body.test_event_code).toBeUndefined();
  });

  test("test code passes through; a future timestamp is clamped to now", async () => {
    const body = await buildPurchase({ ...order, created_at: "2030-01-01T00:00:00Z" }, { currency: "DZD", testEventCode: "TEST123" }, now);
    expect(body.test_event_code).toBe("TEST123");
    expect((body.data as Record<string, unknown>[])[0].event_time).toBe(now);
  });
});
