/**
 * Client-side compression before Storage upload — Supabase serves exactly
 * what lands in the bucket (no image transformations on the free plan), so a
 * raw 4MB phone photo would be shipped to every shopper.
 *
 * Every upload becomes THREE WebP renditions of the same picture, following
 * the `-lg / -md / -sm` contract the seeded `/images/` files already use
 * (see `dbSrcSet` / `dbSize` in lib/media.ts):
 *   lg 1400 px — product page, zoomed gallery
 *   md  640 px — shop cards on a phone, grids
 *   sm  360 px — thumbnails, cart, mix list
 * The browser then downloads the smallest one that is sharp for the slot,
 * which is what keeps pages fast and Supabase egress (5 GB/month) low.
 * Transparency (PNG cut-outs) is preserved: WebP keeps the alpha channel.
 */
export const RENDITIONS = { lg: 1400, md: 640, sm: 360 } as const;
export type Rendition = keyof typeof RENDITIONS;
export type RenditionSet = Record<Rendition, Blob>;

const QUALITY: Record<Rendition, number> = { lg: 0.84, md: 0.8, sm: 0.78 };

async function encode(bitmap: ImageBitmap, maxEdge: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  // a browser that can't encode WebP silently returns PNG — not what we want
  return blob && blob.type === "image/webp" ? blob : null;
}

/** The three renditions, or null when this browser/file can't produce them. */
export async function compressImageSet(file: File): Promise<RenditionSet | null> {
  // a canvas keeps only the first frame of a GIF: those go up as they are
  if (file.type === "image/gif") return null;
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const out: Partial<RenditionSet> = {};
      for (const key of Object.keys(RENDITIONS) as Rendition[]) {
        const blob = await encode(bitmap, RENDITIONS[key], QUALITY[key]);
        if (!blob) return null;
        out[key] = blob;
      }
      return out as RenditionSet;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

/** Single-file fallback (GIFs, browsers without WebP encoding): one capped image. */
export async function compressImage(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const blob = await encode(bitmap, RENDITIONS.lg, QUALITY.lg);
    bitmap.close();
    if (!blob) return file;
    return blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}
