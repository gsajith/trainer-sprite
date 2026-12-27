/** "1 credit", "7 unused credits". */
export const counted = (credits: number, unused = "") => `${credits} ${unused}${credits === 1 ? "credit" : "credits"}`;

/** What the browser asks before an account is deleted. */
export const warning = (email: string, credits: number) =>
  `Delete ${email} for good? You lose ${credits ? `${counted(credits, "unused ")} and ` : ""}the sprites on this page.`;
