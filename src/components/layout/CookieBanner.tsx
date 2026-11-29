import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Mascot } from "@/components/mascot/Mascot";
import { useLanguage } from "@/i18n/LanguageProvider";
import { useConsent } from "@/store/consent";

/**
 * The consent card. A compact card at the bottom, never a full-width wall
 * over the shop, and it waits until the splash has lifted (it mounts with the store
 * layout, which sits under the splash curtain anyway).
 *
 * An information notice (Nov 29 2026): the Meta pixel runs for every visitor,
 * so there is nothing left to refuse — the card says what the site stores and
 * what it measures, links the cookie policy, and closes with one button.
 * Hidden on /admin.
 */
export function CookieBanner() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const open = useConsent((state) => state.open);
  const decide = useConsent((state) => state.decide);

  if (pathname.startsWith("/admin")) return null;

  return (
    <AnimatePresence>
      {open && (
        // centred at the bottom on wide screens: the hero's start side carries
        // the tagline and its end side the order button — the middle holds
        // only the scroll seal. The wrapper centres; the motion child animates
        // (framer's transform would overwrite a translate class on one element).
        <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[55] flex justify-center sm:bottom-5">
        <motion.div
          role="dialog"
          aria-live="polite"
          aria-label={t("consent.title")}
          className="pointer-events-auto w-full sm:w-[26rem]"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.6 }}
        >
          <div className="rounded-3xl border border-line bg-panel p-5 shadow-[0_30px_70px_-30px_rgb(0_0_0/0.8)] sm:p-6">
            <div className="flex items-start gap-4">
              <Mascot emotion="wink" palette={["wink"]} size={44} float={false} className="shrink-0" />
              <div>
                <p className="font-display text-xl leading-tight">{t("consent.title")}</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {t("consent.body")}{" "}
                  <Link to="/legal/cookies" className="text-ink underline decoration-brand/60 underline-offset-4">
                    {t("consent.policy")}
                  </Link>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => decide(true)}
              className="mt-5 w-full cursor-pointer rounded-full bg-brand px-4 py-2.5 text-sm font-semibold text-cream"
            >
              {t("consent.accept")}
            </button>
          </div>
        </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
