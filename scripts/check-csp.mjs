/**
 * Build guard: the Content-Security-Policy in vercel.json must never block the
 * Meta pixel again.
 *
 * Nov 29 2026: the policy allowed the pixel's script and its PageView image,
 * but not the `form-action` / `frame-src` Meta uses to send events with
 * parameters — so ViewContent, AddToCart, InitiateCheckout and Purchase were
 * silently dropped by the browser while PageView looked fine. This runs before
 * every build (package.json "build") and fails it if any directive Meta needs
 * is missing, so a future CSP tightening can't cut the pixel off unnoticed.
 *
 *   node scripts/check-csp.mjs
 */
import { readFileSync } from "node:fs";

const REQUIRED = {
  // the pixel library and its per-pixel config
  "script-src": ["https://connect.facebook.net"],
  // PageView and small events go out as an <img>
  "img-src": ["https://*.facebook.com"],
  // fetch / beacon transport
  // + Meta's hosted "Conversions API with Meta" relays (Cloud Run / AWS
  // hosts with generated names), which fbevents.js posts to when that option
  // is on in Events Manager — blocked, the gateway never receives an event
  "connect-src": ["https://*.facebook.com", "https://*.facebook.net", "https://*.run.app", "https://*.on.aws"],
  // events with parameters (ViewContent, AddToCart, Purchase…) are POSTed
  // through a hidden form into a hidden iframe
  "frame-src": ["https://*.facebook.com"],
  "form-action": ["https://*.facebook.com"],
};

const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const policies = (config.headers ?? [])
  .flatMap((block) => block.headers ?? [])
  .filter((h) => h.key.toLowerCase() === "content-security-policy")
  .map((h) => h.value);

if (policies.length === 0) {
  process.stdout.write("check-csp: no Content-Security-Policy in vercel.json — nothing can block Meta.\n");
  process.exit(0);
}

const problems = [];
for (const policy of policies) {
  const directives = Object.fromEntries(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0])
      .map(([name, ...sources]) => [name.toLowerCase(), sources]),
  );
  for (const [name, needed] of Object.entries(REQUIRED)) {
    // a missing directive falls back to default-src (only for fetch directives)
    const sources = directives[name] ?? (name === "form-action" ? null : directives["default-src"]);
    if (!sources) continue; // form-action absent = unrestricted
    for (const source of needed) {
      if (!sources.includes(source) && !sources.includes("*")) problems.push(`${name} is missing ${source}`);
    }
  }
}

if (problems.length) {
  process.stderr.write(
    `check-csp: the Content-Security-Policy in vercel.json would block the Meta pixel:\n  - ${problems.join("\n  - ")}\n` +
      "Add these sources back (see scripts/check-csp.mjs for why each is needed).\n",
  );
  process.exit(1);
}
process.stdout.write("check-csp: the Meta pixel is allowed by the Content-Security-Policy.\n");
