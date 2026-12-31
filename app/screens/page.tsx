import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { type CreatureSource, creatureSource } from "@/lib/creatures";
import { fakeLowPhoto, fakePhoto, fakeSprite, type Shape } from "@/lib/fake-sprite";
import { examplePairs, type Pair, screensOpen } from "@/lib/pairs";
import { spinPairs } from "@/lib/spin-pairs";
import { SpinScreen } from "./spin/spin-screen";
import { Tuner } from "./tuner";

export const metadata: Metadata = { title: "Screens" };

const address = (photo: Buffer) => `data:image/jpeg;base64,${photo.toString("base64")}`;

async function group(shape: Shape): Promise<[Shape, Pair]> {
  const [photo, { sprite }] = await Promise.all([fakePhoto(shape), fakeSprite(shape)]);
  return [shape, { photo: address(photo), sprite: `data:image/png;base64,${sprite.toString("base64")}` }];
}

// On the dev server only. Every state of the site by its own link, with nothing sent to a model.
export default async function ScreensPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  if (!screensOpen(await headers())) notFound();
  const { FONTS } = await import("./fonts");
  const query = (await searchParams) ?? {};
  if (query.state === "spin") return <SpinScreen {...await spinPairs(String(query.set))} creatures={creatureSource()} query={query} />;
  const shapes: Shape[] = ["wide", "square", "tall", "large-wide", "large-square", "large-tall", "large-upright"];
  const [examples, low, ...groups] = await Promise.all([examplePairs(), fakeLowPhoto(), ...shapes.map(group)]);
  return <Tuner {...examples} low={{ ...low, photo: address(low.photo) }} groups={Object.fromEntries(groups)} creatures={creatureSource() ?? madeUp(examples.you.sprite)} fonts={FONTS} />;
}

/** A collection of our own for a server without the setting, with one picture for everybody. */
function madeUp(picture: string): CreatureSource {
  const results = Array.from({ length: 40 }, (_, i) => ({ name: `${["mossy", "sunny", "tiny", "stormy", "sleepy"][i % 5]}-${["pebble", "acorn", "noodle", "button", "teacup", "biscuit", "lantern", "marble"][i % 8]}`, url: `/${i + 1}/` }));
  return { list: `data:application/json,${encodeURIComponent(JSON.stringify({ results }))}`, pictures: `${picture}#{id}`, others: `${picture}#other-{id}` };
}
