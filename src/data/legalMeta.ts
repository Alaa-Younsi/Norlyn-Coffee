/**
 * The legal pages' slugs, order and titles — everything the footer needs.
 *
 * Kept apart from `legal.ts` (the full three-language texts, ~23 KB) on
 * purpose: the footer is on every page, and importing the texts for four
 * titles put all of that prose in the entry bundle. Only the lazy Legal page
 * imports `legal.ts`.
 */
export type LegalSlug = "mentions-legales" | "confidentialite" | "conditions-de-vente" | "cookies";

export const LEGAL_ORDER: LegalSlug[] = ["mentions-legales", "conditions-de-vente", "confidentialite", "cookies"];

export const LEGAL_TITLES: Record<LegalSlug, { fr: string; ar: string; en: string }> = {
  "mentions-legales": { fr: "Mentions légales", ar: "الإشعارات القانونية", en: "Legal notice" },
  "conditions-de-vente": { fr: "Conditions générales de vente", ar: "الشروط العامة للبيع", en: "Terms of sale" },
  confidentialite: { fr: "Politique de confidentialité", ar: "سياسة الخصوصية", en: "Privacy policy" },
  cookies: { fr: "Politique de cookies", ar: "سياسة ملفات تعريف الارتباط", en: "Cookie policy" },
};

export function isLegalSlug(value: string | undefined): value is LegalSlug {
  return !!value && value in LEGAL_TITLES;
}
