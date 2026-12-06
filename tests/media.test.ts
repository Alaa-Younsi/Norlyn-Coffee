/**
 * Image renditions (lib/media.ts): uploads since Dec 2026 are stored as
 * `<uuid>-lg/-md/-sm.webp`, and every "first image" on the site picks the
 * smallest sharp one through dbSrcSet / dbSize. Older single-file uploads and
 * pasted links must come back untouched (they have no siblings to point at).
 */
import { describe, expect, test } from "bun:test";
import { dbSize, dbSrcSet } from "../src/lib/media";

const STORE = "https://x.supabase.co/storage/v1/object/public/product-images";

describe("uploaded renditions", () => {
  const lg = `${STORE}/abc/1234-lg.webp`;
  test("srcSet lists sm, md and the 1400 px original", () => {
    expect(dbSrcSet(lg)).toBe(`${STORE}/abc/1234-sm.webp 360w, ${STORE}/abc/1234-md.webp 640w, ${lg} 1400w`);
  });
  test("dbSize points at the sibling", () => {
    expect(dbSize(lg, "sm")).toBe(`${STORE}/abc/1234-sm.webp`);
    expect(dbSize(lg, "md")).toBe(`${STORE}/abc/1234-md.webp`);
  });
});

describe("files without siblings are left alone", () => {
  for (const url of [`${STORE}/abc/1234.webp`, "https://example.com/photo-lg.webp", `${STORE.replace("product-images", "other")}/a-lg.webp`]) {
    test(url, () => {
      expect(dbSrcSet(url)).toBeUndefined();
      expect(dbSize(url, "sm")).toBe(url);
    });
  }
  test("empty", () => {
    expect(dbSize(null, "sm")).toBe("");
    expect(dbSrcSet(undefined)).toBeUndefined();
  });
});

describe("seeded /images files keep their 1000 px contract", () => {
  test("srcSet", () => {
    expect(dbSrcSet("/images/capsules/green-lg.webp")).toBe(
      "/images/capsules/green-sm.webp 360w, /images/capsules/green-md.webp 640w, /images/capsules/green-lg.webp 1000w",
    );
  });
});
