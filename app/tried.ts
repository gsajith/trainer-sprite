import { unstable_rethrow } from "next/navigation";

/** What a server action says went wrong. It says so too when no answer comes at all, which would otherwise take the whole page away. A redirect passes. */
export const tried = (answer: Promise<string | null>) =>
  answer.catch((error: unknown) => {
    unstable_rethrow(error);
    return "That didn't work. Try again.";
  });
