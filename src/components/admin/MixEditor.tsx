import { useState } from "react";
import { Plus, Shuffle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { tri, useTx } from "@/components/admin/pageBuilder/editorI18n";
import { useAdminMixes, useCatalogue, useSaveMix } from "@/hooks/usePacks";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MixOffer, MixSize, Product } from "@/types/db";

/**
 * Admin → Offres & packs: the capsule mixes (0033). A mix = which products a
 * shopper may combine, and the sizes it comes in (n boxes for a price).
 * place_order re-reads all of this — what is saved here IS the price.
 */
export function MixEditor() {
  const tx = useTx();
  const { data: mixes, isLoading } = useAdminMixes();
  const { data: catalogue } = useCatalogue(true);
  if (isLoading || !mixes || mixes.length === 0) return null;
  return (
    <div className="mt-6 space-y-5">
      {mixes.map((mix) => (
        <MixCard key={`${mix.id}-${mix.updated_at}`} mix={mix} catalogue={catalogue ?? []} />
      ))}
      <p className="text-xs text-muted">
        {tx(
          tri(
            "Le mix remplace la vente à l'unité pour ses capsules : sur leur page, le client choisit une taille puis compose son mix.",
            "The mix replaces single-box sales for its capsules: on their page, the shopper picks a size, then builds the mix.",
            "التشكيلة تعوّض البيع بالعلبة لكبسولاتها: في صفحتها يختار الزبون الحجم ثم يكوّن تشكيلته.",
          ),
        )}
      </p>
    </div>
  );
}

type SizeRow = { n: string; price: string; badge_fr: string; badge_ar: string; badge_en: string; highlight: boolean; note: MixSize["note"] };

function MixCard({ mix, catalogue }: { mix: MixOffer; catalogue: Product[] }) {
  const tx = useTx();
  const save = useSaveMix();
  const [name, setName] = useState({ fr: mix.name_fr, ar: mix.name_ar ?? "", en: mix.name_en ?? "" });
  const [published, setPublished] = useState(mix.status === "published");
  const [products, setProducts] = useState<string[]>(mix.product_ids);
  const [sizes, setSizes] = useState<SizeRow[]>(() =>
    [...mix.sizes]
      .sort((a, b) => a.n - b.n)
      .map((s) => ({
        n: String(s.n),
        price: String(s.price),
        badge_fr: s.badge?.fr ?? "",
        badge_ar: s.badge?.ar ?? "",
        badge_en: s.badge?.en ?? "",
        highlight: Boolean(s.highlight),
        note: s.note ?? null,
      })),
  );
  const [saved, setSaved] = useState(false);

  // only the capsules can be mixed: never a coffret or a product sold another way
  const candidates = catalogue.filter((p) => !p.slug.startsWith("coffret-"));
  const toggle = (id: string) => setProducts((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const setSize = (i: number, patch: Partial<SizeRow>) => setSizes((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const clean: MixSize[] = sizes
    .map((r) => ({
      n: Math.trunc(Number(r.n)),
      price: Math.round(Number(r.price)),
      highlight: r.highlight,
      ...(r.badge_fr || r.badge_ar || r.badge_en ? { badge: { fr: r.badge_fr, ar: r.badge_ar, en: r.badge_en } } : {}),
      ...(r.note ? { note: r.note } : {}),
    }))
    .filter((s) => Number.isFinite(s.n) && s.n > 0 && Number.isFinite(s.price) && s.price > 0)
    .sort((a, b) => a.n - b.n);
  const duplicateSizes = new Set(clean.map((s) => s.n)).size !== clean.length;
  const valid = name.fr.trim() && products.length > 0 && clean.length > 0 && !duplicateSizes;

  const submit = () => {
    if (!valid) return;
    save.mutate(
      {
        id: mix.id,
        slug: mix.slug,
        status: published ? "published" : "draft",
        name_fr: name.fr.trim(),
        name_ar: name.ar.trim() || null,
        name_en: name.en.trim() || null,
        product_ids: products,
        sizes: clean,
        free_shipping: mix.free_shipping,
        max_per_order: mix.max_per_order,
        sort_order: mix.sort_order,
      },
      {
        onSuccess: () => {
          setSaved(true);
          setTimeout(() => setSaved(false), 1800);
        },
      },
    );
  };

  return (
    <Panel className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-2xl">
          <Shuffle size={20} className="text-brand" />
          {mix.name_fr}
        </h2>
        <Switch label={tx(tri("En ligne", "Live", "منشور"))} checked={published} onChange={setPublished} />
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {(["fr", "ar", "en"] as const).map((l) => (
          <label key={l} className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              {tx(tri("Nom", "Name", "الاسم"))} · {l}
            </span>
            <Input value={name[l]} dir={l === "ar" ? "rtl" : "ltr"} onChange={(e) => setName((v) => ({ ...v, [l]: e.target.value }))} />
          </label>
        ))}
      </div>

      <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
        {tx(tri("Capsules du mix", "Capsules in the mix", "كبسولات التشكيلة"))}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {candidates.map((p) => {
          const on = products.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => toggle(p.id)}
              aria-pressed={on}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors",
                on ? "border-brand bg-brand/15 text-ink" : "border-line text-muted hover:text-ink",
              )}
            >
              {p.name_fr}
            </button>
          );
        })}
      </div>

      <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
        {tx(tri("Tailles et prix", "Sizes and prices", "الأحجام والأسعار"))}
      </p>
      <div className="mt-2 space-y-2">
        {sizes.map((r, i) => {
          const n = Number(r.n);
          const price = Number(r.price);
          return (
            <div key={i} className="grid items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[5rem_7rem_1fr_1fr_1fr_auto_auto]">
              <label className="block">
                <span className="mb-1 block text-[0.75rem] uppercase tracking-wider text-muted">{tx(tri("Boîtes", "Boxes", "علب"))}</span>
                <Input type="number" min="1" value={r.n} onChange={(e) => setSize(i, { n: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.75rem] uppercase tracking-wider text-muted">{tx(tri("Prix total (DA)", "Total price (DA)", "السعر الكلي"))}</span>
                <Input type="number" min="1" value={r.price} onChange={(e) => setSize(i, { price: e.target.value })} />
              </label>
              {(["fr", "ar", "en"] as const).map((l) => (
                <label key={l} className="block">
                  <span className="mb-1 block text-[0.75rem] uppercase tracking-wider text-muted">
                    {tx(tri("Ruban", "Ribbon", "شريط"))} · {l}
                  </span>
                  <Input
                    value={r[`badge_${l}`]}
                    dir={l === "ar" ? "rtl" : "ltr"}
                    onChange={(e) => setSize(i, { [`badge_${l}`]: e.target.value } as Partial<SizeRow>)}
                  />
                </label>
              ))}
              <div className="pb-2 text-xs text-muted tabular-nums" dir="ltr">
                {n > 0 && price > 0 ? `${formatPrice(Math.round(price / n))} / ${tx(tri("boîte", "box", "علبة"))}` : ""}
              </div>
              <button
                type="button"
                onClick={() => setSizes((rows) => rows.filter((_, j) => j !== i))}
                aria-label={tx(tri("Supprimer", "Delete", "حذف"))}
                className="mb-1 cursor-pointer rounded-full p-2 text-muted hover:text-red-400"
              >
                <Trash2 size={15} />
              </button>
              <label className="flex items-center gap-2 text-xs text-muted sm:col-span-7">
                <input
                  type="radio"
                  name={`hl-${mix.id}`}
                  checked={r.highlight}
                  onChange={() => setSizes((rows) => rows.map((x, j) => ({ ...x, highlight: j === i })))}
                  className="accent-[rgb(var(--c-brand))]"
                />
                {tx(tri("Sélectionnée à l'ouverture", "Selected when the page opens", "مختار عند الفتح"))}
              </label>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setSizes((rows) => [...rows, { n: "", price: "", badge_fr: "", badge_ar: "", badge_en: "", highlight: false, note: null }])}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1.5 text-sm text-muted hover:text-ink"
        >
          <Plus size={14} />
          {tx(tri("Ajouter une taille", "Add a size", "إضافة حجم"))}
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={submit} disabled={!valid || save.isPending}>
          {saved ? tx(tri("Enregistré ✓", "Saved ✓", "تم الحفظ ✓")) : tx(tri("Enregistrer le mix", "Save the mix", "حفظ التشكيلة"))}
        </Button>
        {duplicateSizes && <span className="text-xs text-red-400">{tx(tri("Deux tailles identiques.", "Two identical sizes.", "حجمان متطابقان."))}</span>}
        <span className="text-xs text-muted">{tx(tri("Livraison toujours payante.", "Delivery always charged.", "التوصيل دائماً مدفوع."))}</span>
      </div>
    </Panel>
  );
}
