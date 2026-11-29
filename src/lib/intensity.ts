/**
 * The intensity printed on the box ("Intensité 8"), which is the number a
 * shopper compares in the shop aisle — so it is the number the site shows.
 *
 * Since 0029 it is set per product in the admin (`products.intensity_levels`):
 * one number for a single box, several for an assortment ("Mixte 8 · 10 · 11 ·
 * 13"), none for a box that prints no number (the flavours). The `intensity`
 * column (0–100) only drives the bean row when no number is set.
 *
 * The maps below are the values read off the client's packaging, kept as a
 * fallback for a database that hasn't run 0029 yet.
 */
export const INTENSITY_SCALE = 13;

const PRINTED: Record<string, number[]> = {
  "moriva-vert": [8],
  "moriva-or": [10],
  "moriva-brun": [11],
  "moriva-noir": [13],
  "coffret-mixte-intensites": [8, 10, 11, 13],
};

export interface IntensitySource {
  slug?: string | null;
  intensity?: number | null;
  intensity_levels?: number[] | null;
}

/** every number printed on the box, softest first ([] = none) */
export function intensityLevels(p: IntensitySource | null | undefined): number[] {
  if (!p) return [];
  const own = (p.intensity_levels ?? []).filter((n) => Number.isFinite(n) && n > 0);
  if (Array.isArray(p.intensity_levels)) return [...own].sort((a, b) => a - b);
  return p.slug ? (PRINTED[p.slug] ?? []) : [];
}

/** The number on the box, or null when it has none — or several (see mixed). */
export function printedIntensity(p: IntensitySource | null | undefined): number | null {
  const levels = intensityLevels(p);
  return levels.length === 1 ? levels[0] : null;
}

/** An assortment's intensities, or null for a single-intensity box. */
export function mixedIntensities(p: IntensitySource | null | undefined): number[] | null {
  const levels = intensityLevels(p);
  return levels.length > 1 ? levels : null;
}

/** How many of five beans to fill: from the printed number when there is one. */
export function intensityBeans(p: IntensitySource | null | undefined): number {
  const printed = printedIntensity(p);
  if (printed !== null) return Math.max(1, Math.min(5, Math.round((printed / INTENSITY_SCALE) * 5)));
  return Math.round(((p?.intensity ?? 0) / 100) * 5);
}

/** "8, 10, 11, 13" (admin input) → [8, 10, 11, 13]; anything unreadable is dropped */
export function parseIntensityLevels(text: string): number[] {
  return [...new Set(text.split(/[^0-9]+/).filter(Boolean).map(Number))]
    .filter((n) => n >= 1 && n <= 20)
    .sort((a, b) => a - b);
}
