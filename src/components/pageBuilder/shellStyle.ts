/**
 * The page builder's shared section styles and hooks (not components, so they
 * live outside shell.tsx — fast refresh needs component-only modules).
 */
import { cn } from "@/lib/utils";
import type { Anim, Block } from "@/lib/pageBuilder/types";
import { usePage } from "./context";

export const PAD = { none: "py-0", sm: "py-8", md: "py-14", lg: "py-20 @3xl:py-24", xl: "py-28 @3xl:py-36" } as const;
export const WIDTH = { narrow: "max-w-3xl", normal: "max-w-6xl", wide: "max-w-7xl", full: "max-w-none" } as const;
export const TONE = {
  none: "",
  surface: "bg-[var(--pb-surface)]",
  accent: "bg-[var(--pb-accent)] text-[var(--pb-bg)] [--pb-muted:color-mix(in_srgb,var(--pb-bg)_70%,transparent)]",
  gradient:
    "bg-[linear-gradient(140deg,var(--pb-surface),var(--pb-bg)_55%,color-mix(in_srgb,var(--pb-accent)_22%,var(--pb-bg)))]",
  dark: "bg-black/45",
  image: "bg-cover bg-center",
} as const;

export const SECTION_ID: Partial<Record<Block["type"], string>> = { price: "pb-price", checkout: "pb-checkout", offers: "pb-offers" };

export function useAnim(block: Block): Anim {
  const { theme } = usePage();
  return block.anim === "inherit" ? theme.anim : block.anim;
}

export function useHeading() {
  const { theme } = usePage();
  return cn(
    "font-display font-medium tracking-[-0.03em] leading-[1]",
    theme.font === "serif" && "italic font-normal",
    theme.font === "sans" && "font-sans font-semibold tracking-[-0.02em]",
  );
}

/** list items stagger only when the theme asks for it */
export function useItemAnim(block: Block): Anim {
  const { theme } = usePage();
  const anim = useAnim(block);
  return theme.stagger && anim !== "none" ? anim : "none";
}
