// Pure ECOTRACK helpers — no imports, no I/O — so the matching rules can be
// exercised with plain Bun/Node outside Deno.

/**
 * delivery_prices.wilaya spellings (0001 + 0014) → official wilaya code.
 * The array index + 1 IS the code for the 58 of Loi 19-12.
 */
const WILAYAS_58 = [
  "Adrar", "Chlef", "Laghouat", "Oum El Bouaghi", "Batna", "Béjaïa", "Biskra", "Béchar", "Blida", "Bouira",
  "Tamanrasset", "Tébessa", "Tlemcen", "Tiaret", "Tizi Ouzou", "Alger", "Djelfa", "Jijel", "Sétif", "Saïda",
  "Skikda", "Sidi Bel Abbès", "Annaba", "Guelma", "Constantine", "Médéa", "Mostaganem", "M'Sila", "Mascara", "Ouargla",
  "Oran", "El Bayadh", "Illizi", "Bordj Bou Arreridj", "Boumerdès", "El Tarf", "Tindouf", "Tissemsilt", "El Oued", "Khenchela",
  "Souk Ahras", "Tipaza", "Mila", "Aïn Defla", "Naâma", "Aïn Témouchent", "Ghardaïa", "Relizane", "Timimoun",
  "Bordj Badji Mokhtar", "Ouled Djellal", "Béni Abbès", "In Salah", "In Guezzam", "Touggourt", "Djanet", "El M'Ghair", "El Meniaa",
];

/** Loi 26-06 wilayas (0014): own code + the wilaya they were split from. */
const WILAYAS_NEW: [code: number, name: string, parent: string][] = [
  [59, "Aflou", "Laghouat"],
  [60, "Barika", "Batna"],
  [61, "El Kantara", "Biskra"],
  [62, "Bir El Ater", "Tébessa"],
  [63, "El Aricha", "Tlemcen"],
  [64, "Ksar Chellala", "Tiaret"],
  [65, "Aïn Oussera", "Djelfa"],
  [66, "Messaad", "Djelfa"],
  [67, "Ksar El Boukhari", "Médéa"],
  [68, "Bou Saâda", "M'Sila"],
  [69, "El Abiodh Sidi Cheikh", "El Bayadh"],
];

/** lowercase, no accents, letters and digits only: "Aïn Témouchent" → "aintemouchent" */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export interface WilayaCodes {
  /** the wilaya's own code */
  code: number;
  /** for 59–69: the code of the wilaya it was split from (ECOTRACK may still file it there) */
  parent: number | null;
}

const BY_NAME = new Map<string, WilayaCodes>();
WILAYAS_58.forEach((name, i) => BY_NAME.set(norm(name), { code: i + 1, parent: null }));
for (const [code, name, parent] of WILAYAS_NEW) {
  BY_NAME.set(norm(name), { code, parent: WILAYAS_58.findIndex((n) => n === parent) + 1 });
}

export function wilayaCodes(name: string): WilayaCodes | null {
  return BY_NAME.get(norm(name)) ?? null;
}

/** The codes to try, in order, when looking a wilaya up at ECOTRACK. */
export function candidateCodes(name: string): number[] {
  const c = wilayaCodes(name);
  if (!c) return [];
  return c.parent ? [c.code, c.parent] : [c.code];
}

// ----------------------------------------------------------------- communes
export interface EcoCommune {
  nom: string;
  wilaya_id: number;
  code_postal?: string | null;
  has_stop_desk?: number | boolean | null;
  is_active?: number | boolean | null;
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

const active = (c: EcoCommune) => c.is_active === undefined || c.is_active === null || Number(c.is_active) === 1;

/**
 * Our commune name (from the checkout's list) → the ECOTRACK commune, or null
 * when nothing is close enough to be sure. Exact (normalised) first, then the
 * usual transliteration drift ("Ain"/"Aïn", "El"/"Al", a dash, a doubled
 * letter) by edit distance — never a guess between two equally close names.
 */
export function matchCommune(ours: string, list: EcoCommune[]): EcoCommune | null {
  const pool = list.filter(active);
  const n = norm(ours);
  if (!n) return null;
  const exact = pool.find((c) => norm(c.nom) === n);
  if (exact) return exact;
  const alt = (s: string) => s.replace(/^al/, "el").replace(/ou/g, "u").replace(/(.)\1/g, "$1");
  const na = alt(n);
  const loose = pool.filter((c) => alt(norm(c.nom)) === na);
  if (loose.length === 1) return loose[0];
  const scored = pool
    .map((c) => ({ c, d: lev(alt(norm(c.nom)), na) }))
    .sort((a, b) => a.d - b.d);
  const best = scored[0];
  if (!best) return null;
  const limit = na.length >= 8 ? 2 : 1;
  if (best.d > limit) return null;
  if (scored[1] && scored[1].d === best.d) return null;
  return best.c;
}

// -------------------------------------------------------------- the order
export interface OrderRow {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  wilaya: string;
  city: string;
  address: string | null;
  notes: string | null;
  total: number | string;
  delivery_type: "home" | "office";
}

export interface ItemRow {
  name_fr: string;
  quantity: number;
  pack_contents?: { name_fr: string; quantity: number }[] | null;
}

/** "Moriva Noir x2, Coffret Mixte — 4 coffrets x1" — capped at 255 like the API */
export function productLine(items: ItemRow[]): string {
  const text = items.map((i) => `${i.name_fr} x${i.quantity}`).join(", ");
  return text.length > 255 ? `${text.slice(0, 252)}...` : text;
}

/** The query parameters of POST /api/v1/create/order. */
export function createParams(order: OrderRow, items: ItemRow[], commune: EcoCommune, stopDesk: boolean): Record<string, string> {
  const phone = order.customer_phone.replace(/\D/g, "");
  const address = (order.address ?? "").trim() || `${order.city}, ${order.wilaya}`;
  const params: Record<string, string> = {
    reference: order.order_number,
    nom_client: order.customer_name.slice(0, 255),
    telephone: phone,
    adresse: address.slice(0, 255),
    commune: commune.nom,
    code_wilaya: String(commune.wilaya_id),
    // cash to collect = what the customer owes, delivery included
    montant: String(Math.round(Number(order.total))),
    produit: productLine(items),
    type: "1",
    stop_desk: stopDesk ? "1" : "0",
  };
  if (commune.code_postal) params.code_postal = String(commune.code_postal);
  if (order.notes?.trim()) params.remarque = order.notes.trim().slice(0, 255);
  return params;
}

// -------------------------------------------------------------- statuses
/** ECOTRACK status slug → our order status (null = leave it alone). */
export function orderStatusFor(slug: string): "shipped" | "delivered" | "cancelled" | null {
  const s = norm(slug);
  if (["livrenonencaisse", "encaissenonpaye", "paiementsprets", "payeetarchive", "livred", "encaissed", "payed"].includes(s)) {
    return "delivered";
  }
  // a return physically back with the shop: cancelling it restocks (0003 trigger)
  if (["retourrecu", "retourarchive"].includes(s)) return "cancelled";
  if (["enramassage", "vershub", "enhub", "verswilaya", "enlivraison", "suspendu", "retourchezlivreur", "retourtransitentrepot", "retourentraitement"].includes(s)) {
    return "shipped";
  }
  return null;
}

/** statuses after which there is nothing more to fetch */
export function isFinal(slug: string | null): boolean {
  if (!slug) return false;
  return ["payeetarchive", "retourarchive", "annule", "retourrecu"].includes(norm(slug));
}
