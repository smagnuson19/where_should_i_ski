import posthog from "posthog-js";

// Official names from the PostHog Next.js guide, with the original names kept
// so an existing Vercel env still works.
const posthogKey =
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ||
  process.env.NEXT_PUBLIC_POSTHOG_KEY;

const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;
const posthogRegion = posthogHost?.includes("eu.")
  ? "eu"
  : process.env.NEXT_PUBLIC_POSTHOG_REGION === "eu"
    ? "eu"
    : "us";

if (posthogKey) {
  posthog.init(posthogKey, {
    // Relative host sends events through the /ingest rewrites in next.config.ts.
    // Set NEXT_PUBLIC_POSTHOG_HOST to override (for example https://us.i.posthog.com).
    api_host: posthogHost || "/ingest",
    ui_host: `https://${posthogRegion}.posthog.com`,
    defaults: "2026-08-30",
    capture_exceptions: true,
    debug: process.env.NODE_ENV === "development",
  });
}
