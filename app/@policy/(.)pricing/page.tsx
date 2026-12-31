import PricingPage from "@/app/pricing/page";
import { Over } from "@/app/over";

export { metadata } from "@/app/pricing/page";

/** The same page, over the one whose link led here. */
export default function PricingOver() {
  return (
    <Over>
      <PricingPage />
    </Over>
  );
}
