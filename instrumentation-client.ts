import { startVisit } from "./lib/visit";

// Next.js runs this in the browser before a page starts. Without a key nothing is loaded and nothing is sent.
const key = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
if (key) {
  startVisit();
  import("./lib/posthog").then(({ startPostHog }) => startPostHog(key)).catch(() => {}); // the site works the same without it
}
