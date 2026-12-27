import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { type AnyModel, type Choice, DEFAULT_WAY, type GenerateReply, LOCAL, MODELS, MODES, type Mode, OVERWORLD_MANNEQUIN, type Way, WAYS } from "@/lib/generate-api";
import { cached, generate, fromElsewhere, mannequinPicture, money, onThisComputer } from "@/lib/generator";
import { MAX_UPLOAD_BYTES } from "@/lib/match-api";
import { pictureFormat, readUpTo } from "@/lib/upload";

const reply = (status: number, body: GenerateReply) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (status: number, error: string) => reply(status, { error, cost: 0 });

/** One click on "Generate sprite". The body is the photo, and the choices are in the address. */
export async function POST(request: Request) {
  if (!onThisComputer(request.headers)) return new Response(null, { status: 404 });
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return refuse(401, "Your access has ended. Reload the page.");

  // Browsers send the cookie from any localhost port, so another project's page could spend money here.
  if (fromElsewhere(request.headers)) return refuse(403, "Only this page can generate.");

  const asked = new URL(request.url).searchParams;
  const mode = asked.get("mode") ?? "";
  const model = asked.get("model") ?? "";
  if (!Object.hasOwn(MODES, mode) || !(Object.hasOwn(MODELS, model) || (model === LOCAL && mode === "trainer"))) return refuse(400, "No such mode or model.");
  const way = asked.get("way") ?? DEFAULT_WAY;
  if (!Object.hasOwn(WAYS, way)) return refuse(400, "No such way.");
  const ownStart = model === LOCAL ? WAYS[way as Way].start : null;
  const mannequin = mode === "overworld" ? OVERWORLD_MANNEQUIN : (ownStart ?? asked.get("mannequin") ?? "");
  if ((mode === "trainer" && mannequin.startsWith("overworld")) || !(await mannequinPicture(mannequin))) return refuse(400, "That mannequin isn't in the sprite folder.");
  const choice: Choice = { mode: mode as Mode, model: model as AnyModel, mannequin, ...(model === LOCAL && { way: way as Way }) };

  const photo = await readUpTo(request, MAX_UPLOAD_BYTES);
  if (!photo || pictureFormat(photo) !== "jpeg") return refuse(415, "That photo can't be used.");

  if (!asked.has("force")) {
    const saved = await cached(photo, choice);
    if (saved) return reply(200, { result: saved, cached: true, ...(await money()) });
  }

  // The script checks its daily spend limit itself, before the paid call (ADR 0003).
  try {
    const made = await generate(photo, choice);
    const now = await money();
    return "error" in made ? reply(502, { ...made, spentToday: now.spentToday }) : reply(200, { result: made, cached: false, ...now });
  } catch (error) {
    console.error("generate failed:", error instanceof Error ? error.name : "unknown");
    if (model === LOCAL) return reply(502, { error: "The local model's script stopped before it finished.", cost: 0, ...(await money()) });
    // The script marks the most a run can cost before it starts, so today's total covers this one.
    return reply(502, { error: "The script stopped before it finished. Today's total counts the most it could have cost.", cost: null, ...(await money()) });
  }
}
