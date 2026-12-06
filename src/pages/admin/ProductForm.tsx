import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Star, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FieldWrapper, Input, Select, Textarea } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { adminToast } from "@/lib/adminToast";
import { useCategories } from "@/hooks/useCategories";
import { useLanguage } from "@/i18n/LanguageProvider";
import { supabase } from "@/lib/supabase";
import { deleteUploadedImage, storeImage } from "@/lib/upload";
import { invalidateProduct } from "@/lib/queryCache";
import { dbSize } from "@/lib/media";
import { cn, slugify } from "@/lib/utils";
import { intensityLevels, parseIntensityLevels } from "@/lib/intensity";
import type { Lang, Product, ProductImage, ProductStatus } from "@/types/db";

interface FormState {
  name_fr: string;
  name_ar: string;
  name_en: string;
  description_fr: string;
  description_ar: string;
  description_en: string;
  details_fr: string;
  details_ar: string;
  details_en: string;
  price: string;
  compare_at_price: string;
  category_id: string;
  stock: string;
  intensity: string;
  intensity_levels: string;
  dosage: string;
  accent_color: string;
  video_url: string;
  featured: boolean;
  packs_only: boolean;
  status: ProductStatus;
}

const EMPTY: FormState = {
  name_fr: "",
  name_ar: "",
  name_en: "",
  description_fr: "",
  description_ar: "",
  description_en: "",
  details_fr: "",
  details_ar: "",
  details_en: "",
  price: "",
  compare_at_price: "",
  category_id: "",
  stock: "0",
  intensity: "",
  intensity_levels: "",
  dosage: "",
  accent_color: "#b08439",
  video_url: "",
  featured: false,
  packs_only: false,
  status: "draft",
};

const LANGS: { key: Lang; dir: "ltr" | "rtl" }[] = [
  { key: "fr", dir: "ltr" },
  { key: "ar", dir: "rtl" },
  { key: "en", dir: "ltr" },
];

function toFormState(product: Product): FormState {
  return {
    name_fr: product.name_fr,
    name_ar: product.name_ar,
    name_en: product.name_en ?? "",
    description_fr: product.description_fr ?? "",
    description_ar: product.description_ar ?? "",
    description_en: product.description_en ?? "",
    details_fr: product.details_fr.join("\n"),
    details_ar: product.details_ar.join("\n"),
    // `?? []` and not a bare `.join`: a row written before migration 0012
    // comes back with the column absent, not empty
    details_en: (product.details_en ?? []).join("\n"),
    price: String(product.price),
    compare_at_price: product.compare_at_price !== null ? String(product.compare_at_price) : "",
    category_id: product.category_id ?? "",
    stock: String(product.stock),
    intensity: product.intensity !== null ? String(product.intensity) : "",
    // the numbers the shop shows today, fallback included, so a first save keeps them
    intensity_levels: intensityLevels(product).join(", "),
    dosage: product.dosage ?? "",
    accent_color: product.accent_color ?? "#b08439",
    video_url: product.video_url ?? "",
    featured: product.featured,
    packs_only: Boolean(product.packs_only),
    status: product.status,
  };
}

/** slug has a unique constraint and slugify("<arabic only>") is "" — probe until free */
async function uniqueSlug(nameFr: string, excludeId?: string): Promise<string> {
  const base = slugify(nameFr) || "produit";
  let candidate = base;
  for (let i = 2; i < 50; i++) {
    let query = supabase.from("products").select("id").eq("slug", candidate);
    if (excludeId) query = query.neq("id", excludeId);
    const { data, error } = await query.limit(1);
    if (error) throw error;
    if (!data || data.length === 0) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

/** Compress + upload one file (lg/md/sm renditions) to the product's folder and insert its row. */
async function uploadProductImage(
  productId: string,
  file: File,
  sortOrder: number,
  alt: string,
): Promise<ProductImage> {
  const url = await storeImage(file, productId);
  const { data: row, error: insError } = await supabase
    .from("product_images")
    .insert({ product_id: productId, url, alt, sort_order: sortOrder })
    .select()
    .single();
  if (insError) throw insError;
  return row as ProductImage;
}

export function ProductForm() {
  const { id } = useParams();
  const isNew = !id || id === "new";
  const { t } = useLanguage();

  const { data: product, isLoading } = useQuery({
    queryKey: ["admin-product", id],
    enabled: !isNew,
    queryFn: async (): Promise<Product | null> => {
      const { data, error } = await supabase
        .from("products")
        .select("*, product_images(*)")
        .eq("id", id as string)
        .order("sort_order", { referencedTable: "product_images", ascending: true })
        .maybeSingle();
      if (error) throw error;
      return data as Product | null;
    },
  });

  if (!isNew && isLoading) return <p className="text-muted">{t("common.loading")}</p>;
  if (!isNew && !product) return <p className="text-muted">{t("product.notFound")}</p>;

  return (
    <ProductFormInner
      key={product?.id ?? "new"}
      productId={isNew ? null : (id as string)}
      initial={product ? toFormState(product) : EMPTY}
      packsOnlyKnown={Boolean(product && "packs_only" in product)}
      levelsKnown={Boolean(product && "intensity_levels" in product)}
      initialImages={
        product ? [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order) : []
      }
    />
  );
}

interface PendingImage {
  key: string;
  file: File;
  previewUrl: string;
}

function ProductFormInner({
  productId,
  initial,
  packsOnlyKnown,
  levelsKnown,
  initialImages,
}: {
  productId: string | null;
  initial: FormState;
  /** the row came back with the 0023 column, so it is safe to write */
  packsOnlyKnown: boolean;
  /** the row came back with the 0029 column */
  levelsKnown: boolean;
  initialImages: ProductImage[];
}) {
  const isNew = productId === null;
  const navigate = useNavigate();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const { data: categories } = useCategories();

  const [form, setForm] = useState<FormState>(initial);
  const [activeLang, setActiveLang] = useState<Lang>("fr");
  const [images, setImages] = useState<ProductImage[]>(initialImages);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Local previews are object URLs — they must be revoked, or navigating away
  // with unsaved images leaks a blob for the life of the tab. Mirrored into a
  // ref (updated in its own effect, never mutated during render) so the
  // unmount-only cleanup below sees the LATEST list rather than a stale one
  // captured when it first ran.
  const pendingRef = useRef(pending);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);
  useEffect(() => {
    return () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
  }, []);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const invalidate = () => invalidateProduct(queryClient, productId);

  const isLangComplete = (lang: Lang) => form[`name_${lang}`].trim().length > 0;

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    if (isNew) {
      // No product row exists yet — stage locally, upload happens on submit.
      setPending((prev) => [
        ...prev,
        ...files.map((file) => ({ key: crypto.randomUUID(), file, previewUrl: URL.createObjectURL(file) })),
      ]);
      e.target.value = "";
      return;
    }

    setUploading(true);
    setError(null);
    try {
      for (const [i, file] of files.entries()) {
        const row = await uploadProductImage(productId, file, images.length + i, form.name_fr);
        setImages((prev) => [...prev, row]);
      }
      invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      adminToast.error("admin.toast.uploadError");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const removePending = (key: string) => {
    setPending((prev) => {
      const target = prev.find((p) => p.key === key);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.key !== key);
    });
  };

  const removeImage = async (image: ProductImage) => {
    // check the error BEFORE dropping it from the list: an RLS refusal here
    // used to leave the photo gone from the form and still live on the shop
    const { error: delError } = await supabase
      .from("product_images")
      .delete()
      .eq("id", image.id);
    if (delError) {
      setError(delError.message);
      adminToast.error("admin.toast.deleteError");
      return;
    }
    // the row is gone, so the file is now unreachable — take it out of the
    // bucket too rather than paying to store it forever. Best-effort: the
    // delete the admin asked for has already succeeded.
    void deleteUploadedImage(image.url);
    setImages((prev) => prev.filter((i) => i.id !== image.id));
    invalidate();
  };

  // the main image = sort_order 0 (every "first image" on the site reads it)
  const [reordering, setReordering] = useState(false);
  const setMainImage = async (image: ProductImage) => {
    const next = [image, ...images.filter((i) => i.id !== image.id)];
    setReordering(true);
    setError(null);
    try {
      for (const [i, img] of next.entries()) {
        if (img.sort_order === i) continue;
        // `.select` because RLS refuses an update silently (0 rows), not with an error
        const { data, error: upError } = await supabase
          .from("product_images")
          .update({ sort_order: i })
          .eq("id", img.id)
          .select("id");
        if (upError) throw upError;
        if (!data?.length) throw new Error("ERR_FORBIDDEN");
      }
      setImages(next.map((img, i) => ({ ...img, sort_order: i })));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      adminToast.error("admin.toast.saveError");
    } finally {
      setReordering(false);
      invalidate();
    }
  };
  const setMainPending = (key: string) =>
    setPending((prev) => {
      const target = prev.find((p) => p.key === key);
      return target ? [target, ...prev.filter((p) => p.key !== key)] : prev;
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name_fr: form.name_fr.trim(),
        name_ar: form.name_ar.trim(),
        name_en: form.name_en.trim() || null,
        description_fr: form.description_fr.trim() || null,
        description_ar: form.description_ar.trim() || null,
        description_en: form.description_en.trim() || null,
        details_fr: form.details_fr.split("\n").map((s) => s.trim()).filter(Boolean),
        details_ar: form.details_ar.split("\n").map((s) => s.trim()).filter(Boolean),
        details_en: form.details_en.split("\n").map((s) => s.trim()).filter(Boolean),
        price: Number(form.price),
        compare_at_price: form.compare_at_price ? Number(form.compare_at_price) : null,
        category_id: form.category_id || null,
        stock: Math.max(0, Math.trunc(Number(form.stock) || 0)),
        intensity: form.intensity ? Math.min(100, Math.max(0, Number(form.intensity))) : null,
        dosage: form.dosage.trim() || null,
        accent_color: form.accent_color || null,
        video_url: form.video_url.trim() || null,
        featured: form.featured,
        // only sent once it matters: before migration 0023 the column doesn't
        // exist, and an unknown column would fail every product save
        ...(form.packs_only || packsOnlyKnown ? { packs_only: form.packs_only } : {}),
        // same rule: before 0029 the column doesn't exist
        ...(levelsKnown || (isNew && form.intensity_levels.trim())
          ? { intensity_levels: parseIntensityLevels(form.intensity_levels) }
          : {}),
        status: form.status,
      };
      if (!payload.name_fr || !Number.isFinite(payload.price) || payload.price < 0) {
        throw new Error(t("err.invalidInput"));
      }

      if (isNew) {
        const slug = await uniqueSlug(payload.name_fr);
        const { data, error: insError } = await supabase
          .from("products")
          .insert({ ...payload, slug })
          .select("id")
          .single();
        if (insError) throw insError;
        const newId = (data as { id: string }).id;

        // Upload whatever was staged before the product existed. One failure
        // must not lose the others or block navigation — the product is
        // already saved, and any leftover file can be added from the edit
        // page that opens next.
        let uploadFailures = 0;
        for (const [i, item] of pending.entries()) {
          try {
            await uploadProductImage(newId, item.file, i, payload.name_fr);
          } catch {
            uploadFailures += 1;
          }
          URL.revokeObjectURL(item.previewUrl);
        }

        invalidate();
        if (uploadFailures > 0) {
          adminToast.error("admin.toast.uploadError");
        } else {
          adminToast.success("admin.toast.saved");
        }
        navigate(`/admin/products/${newId}`, { replace: true });
      } else {
        const { error: upError } = await supabase
          .from("products")
          .update(payload)
          .eq("id", productId);
        if (upError) throw upError;
        invalidate();
        adminToast.success("admin.toast.saved");
        navigate("/admin/products");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // the inline message explains WHAT broke; the toast makes sure a save
      // that failed is never mistaken for one that worked
      adminToast.error("admin.toast.saveError");
    } finally {
      setSaving(false);
    }
  };

  const discountPct =
    form.compare_at_price && Number(form.compare_at_price) > Number(form.price) && Number(form.price) > 0
      ? Math.round((1 - Number(form.price) / Number(form.compare_at_price)) * 100)
      : null;

  return (
    <div>
      <Link
        to="/admin/products"
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-brand"
      >
        <ChevronLeft size={15} className="rtl:rotate-180" />
        {t("common.back")}
      </Link>
      <h1 className="mt-2 font-display text-3xl">
        {isNew ? t("admin.products.new") : form.name_fr}
      </h1>

      <form onSubmit={submit} className="mt-6 space-y-6">
        <Panel className="p-6">
          <h2 className="font-display text-xl">{t("admin.form.section.identity")}</h2>

          <div className="mt-4 inline-flex rounded-full border border-line bg-panel-2/60 p-1">
            {LANGS.map(({ key }) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveLang(key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  activeLang === key ? "bg-brand text-cream" : "text-muted hover:text-ink",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    isLangComplete(key)
                      ? activeLang === key
                        ? "bg-cream"
                        : "bg-emerald-600"
                      : activeLang === key
                        ? "bg-cream/50"
                        : "bg-muted/50",
                  )}
                  title={isLangComplete(key) ? t("admin.form.langComplete") : t("admin.form.langMissing")}
                />
                {key.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-4">
            <FieldWrapper label={t(`admin.form.name${capitalize(activeLang)}` as const)}>
              <Input
                value={form[`name_${activeLang}`]}
                onChange={(e) => set(`name_${activeLang}`, e.target.value)}
                dir={LANGS.find((l) => l.key === activeLang)?.dir}
                required={activeLang === "fr"}
              />
            </FieldWrapper>
            <FieldWrapper label={t(`admin.form.desc${capitalize(activeLang)}` as const)}>
              <Textarea
                value={form[`description_${activeLang}`]}
                onChange={(e) => set(`description_${activeLang}`, e.target.value)}
                dir={LANGS.find((l) => l.key === activeLang)?.dir}
              />
            </FieldWrapper>
            <FieldWrapper label={t(`admin.form.details${capitalize(activeLang)}` as const)}>
              <Textarea
                value={form[`details_${activeLang}`]}
                onChange={(e) => set(`details_${activeLang}`, e.target.value)}
                dir={LANGS.find((l) => l.key === activeLang)?.dir}
              />
            </FieldWrapper>
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="font-display text-xl">{t("admin.form.section.pricing")}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <FieldWrapper label={t("admin.form.price")}>
              <Input type="number" step="0.01" min="0" value={form.price} onChange={(e) => set("price", e.target.value)} required />
            </FieldWrapper>
            <FieldWrapper
              label={t("admin.form.compareAt")}
              hint={discountPct !== null ? `-${discountPct}% ${t("admin.form.discount")}` : undefined}
            >
              <Input type="number" step="0.01" min="0" value={form.compare_at_price} onChange={(e) => set("compare_at_price", e.target.value)} />
            </FieldWrapper>
            <FieldWrapper label={t("admin.form.stock")}>
              <Input type="number" min="0" value={form.stock} onChange={(e) => set("stock", e.target.value)} />
            </FieldWrapper>
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="font-display text-xl">{t("admin.form.section.attributes")}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
            <FieldWrapper label={t("admin.form.category")}>
              <Select value={form.category_id} onChange={(e) => set("category_id", e.target.value)}>
                <option value="">{t("admin.form.noCategory")}</option>
                {(categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_fr}
                  </option>
                ))}
              </Select>
            </FieldWrapper>
            {/* outside the <label>: a link inside it would also focus the select */}
            <Link to="/admin/categories" className="mt-1 inline-block text-xs text-brand hover:underline">
              {t("admin.form.manageCategories")}
            </Link>
            </div>
            <FieldWrapper label={t("admin.form.intensityLevels")} hint={t("admin.form.intensityLevelsHint")}>
              <Input
                value={form.intensity_levels}
                onChange={(e) => set("intensity_levels", e.target.value)}
                placeholder="13   ·   8, 10, 11, 13"
                inputMode="numeric"
                dir="ltr"
              />
            </FieldWrapper>
            <FieldWrapper label={t("admin.form.intensity")} hint={t("admin.form.intensityHint")}>
              <Input type="number" min="0" max="100" value={form.intensity} onChange={(e) => set("intensity", e.target.value)} />
            </FieldWrapper>
            <FieldWrapper label={t("admin.form.dosage")}>
              <Input value={form.dosage} onChange={(e) => set("dosage", e.target.value)} placeholder="5,6 g" />
            </FieldWrapper>
            <FieldWrapper label={t("admin.form.accent")}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.accent_color}
                  onChange={(e) => set("accent_color", e.target.value)}
                  className="h-10 w-14 cursor-pointer rounded-lg border border-line bg-panel"
                  aria-label={t("admin.form.accent")}
                />
                <Input value={form.accent_color} onChange={(e) => set("accent_color", e.target.value)} dir="ltr" />
              </div>
            </FieldWrapper>
            <FieldWrapper label={t("admin.form.videoUrl")} className="sm:col-span-2">
              {/* plain URL — hosting can move to Cloudinary/Bunny with no code change */}
              <Input value={form.video_url} onChange={(e) => set("video_url", e.target.value)} dir="ltr" />
            </FieldWrapper>

            <div className="flex items-center rounded-xl border border-line px-4 py-2.5">
              <Switch
                checked={form.featured}
                onChange={(v) => set("featured", v)}
                label={t("admin.products.featured")}
              />
            </div>
            <div className="rounded-xl border border-line px-4 py-2.5 sm:col-span-2">
              <Switch
                checked={form.packs_only}
                onChange={(v) => set("packs_only", v)}
                label={t("admin.products.packsOnly")}
              />
              <p className="mt-1.5 text-xs text-muted">{t("admin.products.packsOnlyHint")}</p>
            </div>
            <FieldWrapper label={t("admin.products.status")}>
              <div className="inline-flex w-full rounded-full border border-line bg-panel-2/60 p-1">
                {(["draft", "active"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => set("status", status)}
                    className={cn(
                      "flex-1 rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                      form.status === status ? "bg-brand text-cream" : "text-muted hover:text-ink",
                    )}
                  >
                    {t(status === "draft" ? "admin.products.draft" : "admin.products.active")}
                  </button>
                ))}
              </div>
            </FieldWrapper>
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="font-display text-xl">{t("admin.form.images")}</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            {images.map((image, index) => (
              <ImageTile
                key={image.id}
                src={dbSize(image.url, "sm")}
                main={index === 0}
                busy={reordering}
                onMain={() => void setMainImage(image)}
                onDelete={() => void removeImage(image)}
              />
            ))}
            {pending.map((item, index) => (
              <ImageTile
                key={item.key}
                src={item.previewUrl}
                pending
                main={images.length === 0 && index === 0}
                busy={false}
                onMain={() => setMainPending(item.key)}
                onDelete={() => removePending(item.key)}
              />
            ))}
            <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line text-muted hover:border-brand hover:text-brand">
              <Upload size={18} />
              <span className="text-[0.75rem]">
                {uploading ? t("admin.form.uploading") : t("admin.form.upload")}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={uploading}
                onChange={(e) => void handleUpload(e)}
              />
            </label>
          </div>
          <p className="mt-3 text-xs text-muted">{t("admin.form.imagesMainHint")}</p>
          {isNew && (
            <p className="mt-1 text-xs text-muted">{t("admin.form.imagesPendingHint")}</p>
          )}
        </Panel>

        {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <Button type="submit" disabled={saving} size="lg">
          {saving ? t("common.saving") : t("common.save")}
        </Button>
      </form>
    </div>
  );
}

function capitalize<S extends string>(s: S): Capitalize<S> {
  return (s.charAt(0).toUpperCase() + s.slice(1)) as Capitalize<S>;
}

/** One photo in the form: the main one wears a badge, the others a star to promote them. */
function ImageTile({
  src,
  main,
  pending = false,
  busy,
  onMain,
  onDelete,
}: {
  src: string;
  main: boolean;
  pending?: boolean;
  busy: boolean;
  onMain: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="group relative">
      <img
        src={src}
        alt=""
        width={96}
        height={96}
        loading="lazy"
        decoding="async"
        className={cn(
          "h-24 w-24 rounded-xl border bg-panel-2/40 object-contain",
          main ? "border-brand ring-2 ring-brand/40" : pending ? "border-dashed border-brand/50 opacity-80" : "border-line",
        )}
      />
      {main ? (
        <span className="absolute inset-x-1 bottom-1 rounded-md bg-brand py-0.5 text-center text-[0.68rem] font-semibold text-cream">
          {t("admin.form.mainImage")}
        </span>
      ) : (
        <button
          type="button"
          onClick={onMain}
          disabled={busy}
          title={t("admin.form.setMain")}
          aria-label={t("admin.form.setMain")}
          className="absolute bottom-1 start-1 cursor-pointer rounded-full bg-black/65 p-1.5 text-cream transition-colors hover:bg-brand disabled:cursor-wait disabled:opacity-50"
        >
          <Star size={13} />
        </button>
      )}
      <button
        type="button"
        onClick={onDelete}
        // always visible on touch screens (no hover there), on hover otherwise
        className="absolute -top-2 -end-2 cursor-pointer rounded-full bg-red-600 p-1 text-white transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
        aria-label={t("common.delete")}
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}
