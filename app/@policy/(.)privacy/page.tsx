import PrivacyPage from "@/app/privacy/page";
import { Over } from "@/app/over";

export { metadata } from "@/app/privacy/page";
export const dynamic = "force-dynamic"; // as on the page itself

/** The same page, over the one whose link led here. */
export default function PrivacyOver() {
  return (
    <Over path="/privacy">
      <PrivacyPage />
    </Over>
  );
}
