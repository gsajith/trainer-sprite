import { startVisit } from "./lib/visit";

// Next.js runs this in the browser before a page starts. Without a key nothing is loaded and nothing is sent.
const key = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
if (key) {
  try {
    startVisit();
  } catch {} // an old browser can lack what it reads with, and the page has to start all the same
  import("./lib/posthog").then(({ startPostHog }) => startPostHog(key)).catch(() => {}); // the site works the same without it
}
