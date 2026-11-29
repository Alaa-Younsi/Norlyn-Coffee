import type { PackItem, PackPricing } from "@/lib/packPricing";

export type ProductStatus = "active" | "draft";
export type OrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";
export type DeliveryType = "home" | "office";
/**
 * FR is the source language and the only one guaranteed present: every
 * localized column exists as `*_fr` / `*_ar` / `*_en`, but only the French one
 * is NOT NULL. `pickLang` in lib/localized.ts is the reader — it falls back to
 * French for a row the client added before writing its English, so a
 * half-translated catalogue is a partly French page and never an empty one.
 */
export type Lang = "fr" | "ar" | "en";

export interface Category {
  id: string;
  slug: string;
  name_fr: string;
  name_ar: string;
  name_en: string | null;
  description_fr: string | null;
  description_ar: string | null;
  description_en: string | null;
  image_url: string | null;
  sort_order: number;
  created_at: string;
}

export interface ProductImage {
  id: string;
  product_id: string;
  url: string;
  alt: string | null;
  sort_order: number;
}

export interface Product {
  id: string;
  slug: string;
  name_fr: string;
  name_ar: string;
  name_en: string | null;
  description_fr: string | null;
  description_ar: string | null;
  description_en: string | null;
  details_fr: string[];
  details_ar: string[];
  details_en: string[];
  price: number;
  compare_at_price: number | null;
  category_id: string | null;
  stock: number;
  style_code: string | null;
  intensity: number | null;
  /** 0029 — the number(s) printed on the box; several = an assortment */
  intensity_levels?: number[] | null;
  dosage: string | null;
  accent_color: string | null;
  colors: string[];
  sizes: string[];
  video_url: string | null;
  featured: boolean;
  status: ProductStatus;
  /** 0023: only orderable inside a pack (absent before that migration runs) */
  packs_only?: boolean;
  created_at: string;
  updated_at: string;
  product_images?: ProductImage[];
}

export interface Order {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  wilaya: string;
  city: string;
  address: string | null;
  notes: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  language: Lang;
  delivery_type: DeliveryType;
  created_at: string;
  /** set once, by claim_order_notification() — see the notify edge function */
  notified_at?: string | null;
  /** 0025 — ECOTRACK parcel (absent before that migration runs) */
  carrier?: string | null;
  tracking?: string | null;
  carrier_status?: string | null;
  carrier_note?: string | null;
  carrier_error?: string | null;
  carrier_sent_at?: string | null;
  carrier_synced_at?: string | null;
  order_items?: OrderItem[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  name_fr: string;
  name_ar: string;
  /** null on lines placed before migration 0012 added the column */
  name_en: string | null;
  price: number;
  quantity: number;
  color: string | null;
  size: string | null;
  image_url: string | null;
  /** Buy price frozen at sale time (0006) — margin must never re-join live. */
  unit_cost?: number;
  /** set on a pack line (0021); product_id is then null */
  pack_id?: string | null;
  /** what ONE pack contained, snapshotted at order time */
  pack_contents?: PackContentLine[] | null;
  /** 0033 — set on a capsule-mix line (contents in pack_contents) */
  mix_offer_id?: string | null;
}

export interface PackContentLine {
  product_id: string;
  slug: string;
  name_fr: string;
  quantity: number;
}

export interface StoreSettings {
  id: number;
  shipping_fee: number;
  free_ship_threshold: number | null;
}

export interface DeliveryPrice {
  id: string;
  wilaya: string;
  home_price: number;
  office_price: number;
  active: boolean;
  updated_at: string;
}

export interface ClientReview {
  id: string;
  client_name: string;
  stars: number;
  review_text: string;
  image_url: string | null;
  active: boolean;
  created_at: string;
}

/* ------------------------------------------------ staff accounts (0004) */

export interface AdminProfile {
  user_id: string;
  email: string | null;
  is_owner: boolean;
  sections: string[];
  active: boolean;
  created_at: string;
}

/** Self-managed per-account order/message notification settings (0016, 0017). */
export interface AdminNotificationPrefs {
  user_id: string;
  email_enabled: boolean;
  notify_email: string | null;
  whatsapp_enabled: boolean;
  whatsapp_number: string | null;
  callmebot_apikey: string | null;
  updated_at: string;
}

/* --------------------------------------------------- meta pixels (0005) */

export type PixelScope = "all" | "paths" | "products" | "landing";

export type PixelEventKey =
  | "page_view"
  | "view_content"
  | "add_to_cart"
  | "initiate_checkout"
  | "purchase"
  | "lead"
  | "search";

export interface MetaPixel {
  id: string;
  label: string;
  pixel_id: string;
  active: boolean;
  scope: PixelScope;
  match_values: string[];
  events: Partial<Record<PixelEventKey, boolean>>;
  test_event_code: string | null;
  currency: string;
  sort_order: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/* ------------------------------------------------ business suite (0006) */

export type LedgerScope = "online" | "store";

/** 0037 — one source of a product's cost; the product's total = Σ sources */
export interface CostComponent {
  id: string;
  scope: LedgerScope;
  product_id: string | null;
  store_product_id: string | null;
  label: string;
  amount: number;
  sort_order: number;
  created_at: string;
}

export type AdPlatform = "meta" | "tiktok" | "google" | "snapchat" | "influencer" | "other";
export type AdCurrency = "DZD" | "USD" | "EUR";

/** 0037 — a campaign's spend between two dates (spread evenly over its days) */
export interface AdSpend {
  id: string;
  scope: LedgerScope;
  label: string;
  platform: AdPlatform;
  starts_on: string;
  ends_on: string;
  amount: number;
  currency: AdCurrency;
  /** DA for 1 unit of currency (1 for DZD) */
  rate: number;
  amount_dzd: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}
export type StoreItemKind = "product" | "service";
export type PaymentMethod = "cash" | "card" | "transfer" | "other";
export type ExpenseCategory =
  | "rent"
  | "salary"
  | "marketing"
  | "delivery"
  | "supplies"
  | "utilities"
  | "other";

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
}

export interface ProductCost {
  product_id: string;
  cost_price: number;
  supplier_id: string | null;
  notes: string | null;
  updated_at: string;
}

export interface StoreProduct {
  id: string;
  name: string;
  kind: StoreItemKind;
  sku: string | null;
  category: string | null;
  cost_price: number;
  price: number;
  stock: number;
  supplier_id: string | null;
  active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StockPurchase {
  id: string;
  scope: LedgerScope;
  product_id: string | null;
  store_product_id: string | null;
  label: string | null;
  supplier_id: string | null;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  purchased_at: string;
  notes: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  scope: LedgerScope;
  label: string;
  category: ExpenseCategory;
  amount: number;
  spent_at: string;
  supplier_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface StoreSaleItem {
  id: string;
  sale_id: string;
  store_product_id: string | null;
  name: string;
  kind: StoreItemKind;
  unit_price: number;
  unit_cost: number;
  quantity: number;
  line_total: number;
}

export interface StoreSale {
  id: string;
  sale_number: string;
  customer_name: string | null;
  customer_phone: string | null;
  subtotal: number;
  discount: number;
  total: number;
  cost_total: number;
  payment_method: PaymentMethod;
  sold_at: string;
  notes: string | null;
  created_at: string;
  store_sale_items?: StoreSaleItem[];
}

/* ------------------------------------------------- site content (0007) */

export type SlideKind = "image" | "video";
export type SlidePlacement = "hero" | "gallery";

export interface MediaSlide {
  id: string;
  kind: SlideKind;
  url: string;
  poster_url: string | null;
  title_fr: string | null;
  title_ar: string | null;
  title_en: string | null;
  subtitle_fr: string | null;
  subtitle_ar: string | null;
  subtitle_en: string | null;
  link_url: string | null;
  placement: SlidePlacement;
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SiteImage {
  slot: string;
  url: string;
  alt_fr: string | null;
  alt_ar: string | null;
  alt_en: string | null;
  updated_at: string;
}

/** A named film slot the client fills from the admin — see lib/videoSlots.ts. */
export interface SiteVideo {
  slot: string;
  url: string;
  /** the still the player shows before the first frame decodes */
  poster_url: string | null;
  updated_at: string;
}

export type ArticleStatus = "draft" | "published";

export interface Article {
  id: string;
  slug: string;
  title_fr: string;
  title_ar: string;
  title_en: string | null;
  excerpt_fr: string | null;
  excerpt_ar: string | null;
  excerpt_en: string | null;
  body_fr: string | null;
  body_ar: string | null;
  body_en: string | null;
  cover_url: string | null;
  tag_fr: string | null;
  tag_ar: string | null;
  tag_en: string | null;
  author: string | null;
  read_minutes: number;
  featured: boolean;
  status: ArticleStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export type MessageStatus = "new" | "read" | "archived";

export interface ContactMessage {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  subject: string | null;
  message: string;
  status: MessageStatus;
  created_at: string;
  /** set once, by claim_message_notification() — see the notify edge function */
  notified_at?: string | null;
}

export type SubscriberStatus = "subscribed" | "unsubscribed";

export interface NewsletterSubscriber {
  id: string;
  email: string;
  status: SubscriberStatus;
  /** where the signup came from — 'site' for the footer form */
  source: string;
  created_at: string;
  unsubscribed_at: string | null;
}

/** Minimal payload returned by the get_order_by_number RPC (guest-safe). */
export interface GuestOrder {
  order_number: string;
  customer_name: string;
  wilaya: string;
  city: string;
  delivery_type: DeliveryType;
  subtotal: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  created_at: string;
  items: Array<{
    name_fr: string;
    name_ar: string;
    name_en: string | null;
    price: number;
    quantity: number;
    image_url: string | null;
  }>;
}

/** One row of the owner-only audit log (0020). */
export type AdminActivityAction = "insert" | "update" | "delete" | "login";

export type ActivityValue = string | number | boolean | null | ActivityValue[] | { [key: string]: ActivityValue };

export interface AdminActivity {
  id: number;
  at: string;
  actor_id: string | null;
  actor_email: string | null;
  action: AdminActivityAction;
  table_name: string | null;
  record_id: string | null;
  record_label: string | null;
  /** update: { field: [before, after] } · insert/delete: { field: value } */
  changes: Record<string, ActivityValue>;
}

/** admin_team_overview() — last sign-in / last action per dashboard account. */
export interface TeamOverviewRow {
  user_id: string;
  email: string | null;
  is_owner: boolean;
  active: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  last_action_at: string | null;
  actions_7d: number;
}

// ------------------------------------------------------------ packs (0021)
export type PackStatus = "draft" | "published";

/** one size of a mix: n boxes in total for `price` DA (the whole mix) */
export interface MixSize {
  n: number;
  price: number;
  badge?: { fr?: string; ar?: string; en?: string } | null;
  note?: { fr?: string; ar?: string; en?: string } | null;
  highlight?: boolean;
}

/** 0033 — a mix the shopper composes from `product_ids` (priced by total boxes) */
export interface MixOffer {
  id: string;
  slug: string;
  status: PackStatus;
  name_fr: string;
  name_ar: string | null;
  name_en: string | null;
  product_ids: string[];
  sizes: MixSize[];
  free_shipping: boolean;
  max_per_order: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Pack {
  id: string;
  slug: string;
  status: PackStatus;
  name_fr: string;
  name_ar: string | null;
  name_en: string | null;
  tagline_fr: string | null;
  tagline_ar: string | null;
  tagline_en: string | null;
  cover_url: string | null;
  items: PackItem[];
  pricing: PackPricing;
  starts_at: string | null;
  ends_at: string | null;
  max_per_order: number;
  featured: boolean;
  sort_order: number;
  /** raw page document — always pass through normalizePage() */
  page: unknown;
  created_at: string;
  updated_at: string;
}

export type ProductPageMode = "replace" | "extend";

export interface ProductPage {
  product_id: string;
  enabled: boolean;
  mode: ProductPageMode;
  page: unknown;
  updated_at: string;
}
