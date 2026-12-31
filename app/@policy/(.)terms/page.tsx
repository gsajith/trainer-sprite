import TermsPage from "@/app/terms/page";
import { Over } from "@/app/over";

export { metadata } from "@/app/terms/page";
export const dynamic = "force-dynamic"; // as on the page itself

/** The same page, over the one whose link led here. */
export default function TermsOver() {
  return (
    <Over path="/terms">
      <TermsPage />
    </Over>
  );
}
