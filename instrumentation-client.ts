import { startVisit } from "./lib/visit";

// Next.js runs this in the browser before a page starts. Without a key nothing is loaded and nothing is sent.
const key = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
if (key) {
  try {
    startVisit();
  } catch {} // an old browser can lack what it reads with, and the page has to start all the same
  // An error while the page starts comes before PostHog does.
  const errors: unknown[] = [];
  const hear = (event: ErrorEvent | PromiseRejectionEvent) => void (errors.length < 10 && errors.push("reason" in event ? event.reason : (event.error ?? event.message)));
  addEventListener("error", hear);
  addEventListener("unhandledrejection", hear);
  const early = () => {
    removeEventListener("error", hear);
    removeEventListener("unhandledrejection", hear);
    return errors;
  };
  import("./lib/posthog").then(({ startPostHog }) => startPostHog(key, early)).catch(() => {}); // the site works the same without it
}
