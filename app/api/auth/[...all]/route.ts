import { toNextJsHandler } from "better-auth/next-js";
import { auth, canSignIn } from "@/lib/auth/auth";

export const { GET, POST } = toNextJsHandler(async (request) => (canSignIn() ? auth().handler(request) : new Response(null, { status: 503 })));
