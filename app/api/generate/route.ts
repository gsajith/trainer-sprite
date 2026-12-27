import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { type GenerateReply, MODELS, MODES, type Mode, type Model, OVERWORLD_MANNEQUIN } from "@/lib/generate-api";
import { cached, generate, mannequinPicture, money, spriteFolder } from "@/lib/generator";
import { MAX_UPLOAD_BYTES } from "@/lib/match-api";
import { take } from "@/lib/match-store";
import { pictureFormat, readUpTo } from "@/lib/upload";

const PER_VISITOR = { name: "generate", most: 10, hours: 1 };
const IN_TOTAL = { name: "generate", most: 30, hours: 24 };

const reply = (status: number, body: GenerateReply) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (status: number, error: string) => reply(status, { error, cost: 0 });

/** One click on "Generate sprite". The body is the photo, and the choices are in the address. */
export async function POST(request: Request) {
  if (!spriteFolder()) return new Response(null, { status: 404 });
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return refuse(401, "Your access has ended. Reload the page.");

  // Browsers send the cookie from any localhost port, so another project's page could spend money here.
  if (URL.parse(request.headers.get("origin") ?? "")?.host !== request.headers.get("host")) return refuse(403, "Only this page can generate.");

  const asked = new URL(request.url).searchParams;
  const mode = asked.get("mode") ?? "";
  const model = asked.get("model") ?? "";
  if (!Object.hasOwn(MODES, mode) || !Object.hasOwn(MODELS, model)) return refuse(400, "No such mode or model.");
  const mannequin = mode === "overworld" ? OVERWORLD_MANNEQUIN : (asked.get("mannequin") ?? "");
  if ((mode === "trainer" && mannequin.startsWith("overworld")) || !(await mannequinPicture(mannequin))) return refuse(400, "That mannequin isn't in the sprite folder.");
  const choice = { mode: mode as Mode, model: model as Model, mannequin };

  const photo = await readUpTo(request, MAX_UPLOAD_BYTES);
  if (!photo || pictureFormat(photo) !== "jpeg") return refuse(415, "That photo can't be used.");

  if (!asked.has("force")) {
    const saved = await cached(photo, choice);
    if (saved) return reply(200, { result: saved, cached: true, ...(await money()) });
  }

  // Counted before the paid call, never after (ADR 0003).
  if (!(await take(PER_VISITOR, visitorKey(request.headers))) || !(await take(IN_TOTAL)))
    return refuse(429, "The limit is 10 pictures an hour and 30 a day.");
  try {
    const made = await generate(photo, choice);
    const now = await money();
    return "error" in made ? reply(502, { ...made, spentToday: now.spentToday }) : reply(200, { result: made, cached: false, ...now });
  } catch (error) {
    console.error("generate failed:", error instanceof Error ? error.name : "unknown");
    // The script marks the most a run can cost before it starts, so today's total covers this one.
    return reply(502, { error: "The script stopped before it finished. Today's total counts the most it could have cost.", cost: null, ...(await money()) });
  }
}
