/**
 * The ECOTRACK edge function's pure rules (supabase/functions/ecotrack/logic.ts):
 * wilaya codes, commune matching, the parcel we send, status mapping.
 */
import { describe, expect, test } from "bun:test";
import { candidateCodes, createParams, isFinal, matchCommune, norm, orderStatusFor, productLine, wilayaCodes } from "../supabase/functions/ecotrack/logic";
import type { EcoCommune } from "../supabase/functions/ecotrack/logic";

describe("wilaya codes", () => {
  test("the 58 keep their official number, whatever the accents", () => {
    expect(wilayaCodes("Alger")).toEqual({ code: 16, parent: null });
    expect(wilayaCodes("Béjaïa")?.code).toBe(6);
    expect(wilayaCodes("bejaia")?.code).toBe(6);
    expect(wilayaCodes("M'Sila")?.code).toBe(28);
    expect(wilayaCodes("El Meniaa")?.code).toBe(58);
  });
  test("the 11 of Loi 26-06 try their own code, then the wilaya they came from", () => {
    expect(candidateCodes("Bou Saâda")).toEqual([68, 28]);
    expect(candidateCodes("Aflou")).toEqual([59, 3]);
    expect(candidateCodes("Nowhere")).toEqual([]);
  });
});

describe("commune matching", () => {
  const list: EcoCommune[] = [
    { nom: "Ain Benian", wilaya_id: 16, has_stop_desk: 1, is_active: 1 },
    { nom: "Bab Ezzouar", wilaya_id: 16, has_stop_desk: 1, is_active: 1 },
    { nom: "Hammam Melouane", wilaya_id: 9, has_stop_desk: 0, is_active: 1 },
    { nom: "Old Town", wilaya_id: 16, has_stop_desk: 0, is_active: 0 },
    { nom: "Beni Khaled", wilaya_id: 13, is_active: 1 },
    { nom: "Beni Kholed", wilaya_id: 13, is_active: 1 },
  ];
  test("exact, then accent / spacing / small spelling differences", () => {
    expect(norm("Aïn Témouchent")).toBe("aintemouchent");
    expect(matchCommune("Aïn Benian", list)?.nom).toBe("Ain Benian");
    expect(matchCommune("Bab-Ezzouar", list)?.nom).toBe("Bab Ezzouar");
    expect(matchCommune("Hammam Elouane", list)?.nom).toBe("Hammam Melouane");
  });
  test("never an inactive commune, never a guess between two equally close names", () => {
    expect(matchCommune("Old Town", list)).toBeNull();
    expect(matchCommune("Beni Khiled", list)).toBeNull();
    expect(matchCommune("Somewhere else entirely", list)).toBeNull();
  });
});

describe("the parcel sent to ECOTRACK", () => {
  const order = {
    id: "o1",
    order_number: "NRL-20261129-ABCDEFGHIJ",
    customer_name: "Amina",
    customer_phone: "05 55 12 34 56",
    wilaya: "Alger",
    city: "Bab Ezzouar",
    address: null,
    notes: null,
    total: "3930.00",
    delivery_type: "home" as const,
  };
  const commune: EcoCommune = { nom: "Bab Ezzouar", wilaya_id: 16, code_postal: "16311" };
  test("cash to collect = the order total, delivery included; phone digits only", () => {
    const p = createParams(order, [{ name_fr: "Mix Moriva — 8 boîtes", quantity: 1 }], commune, false);
    expect(p.montant).toBe("3930");
    expect(p.telephone).toBe("0555123456");
    expect(p.code_wilaya).toBe("16");
    expect(p.commune).toBe("Bab Ezzouar");
    expect(p.stop_desk).toBe("0");
    expect(p.type).toBe("1");
    expect(p.adresse).toBe("Bab Ezzouar, Alger");
    expect(p.reference).toBe(order.order_number);
    expect(p.code_postal).toBe("16311");
    expect("remarque" in p).toBe(false);
  });
  test("the product line is capped at 255 characters", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ name_fr: `Produit numéro ${i}`, quantity: 2 }));
    expect(productLine(many).length).toBeLessThanOrEqual(255);
  });
});

describe("status mapping", () => {
  test("delivered, returned, moving — and never anything for unknown slugs", () => {
    expect(orderStatusFor("livre_non_encaisse")).toBe("delivered");
    expect(orderStatusFor("paye_et_archive")).toBe("delivered");
    expect(orderStatusFor("payé_et_archivé")).toBe("delivered");
    expect(orderStatusFor("en_livraison")).toBe("shipped");
    expect(orderStatusFor("retour_recu")).toBe("cancelled");
    expect(orderStatusFor("prete_a_expedier")).toBeNull();
    expect(orderStatusFor("something_new")).toBeNull();
    expect(isFinal("retour_archive")).toBe(true);
    expect(isFinal("en_livraison")).toBe(false);
    expect(isFinal(null)).toBe(false);
  });
});
