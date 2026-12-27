/** What the browser asks before an account is deleted. */
export const warning = (email: string, credits: number) =>
  `Delete ${email} for good? You lose ${credits ? `${credits} unused ${credits === 1 ? "credit" : "credits"} and ` : ""}the sprites on this page.`;
