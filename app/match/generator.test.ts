import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Generated, TestFlow } from "@/lib/generate-api";
import { Generator } from "./generator";

const saved: Generated = {
  id: "20261227-1", mode: "trainer", model: "local", mannequin: "2.1", way: "K", cost: 0, billed: true, seconds: 40,
  time: "2026-12-27T04:10:00-05:00", problem: null, raw: "data:,", sprite: "data:,", mannequinPicture: null,
};
const prices = { "openai/gpt-image-2.6-sunburst": 0.075, "openai/gpt-image-2.6-flare": 0.075, "bytedance/seedream-5.5": 0.045 };
const page = (edges?: string[]) => {
  const start: TestFlow = { earlier: [{ ...saved, edges }], spentToday: 0, expected: { trainer: prices, overworld: prices } };
  return renderToStaticMarkup(createElement(Generator, { photo: new Blob(), mannequin: "2.1", start }));
};

test("a drawing that runs off the picture says at which edge, and a whole or an old one says nothing", () => {
  expect(page(["bottom"])).toContain("The figure reaches the bottom edge, so part of it may be cut off.");
  expect(page(["top", "bottom"])).toContain("reaches the top and bottom edges, so");
  for (const whole of [page([]), page()]) expect(whole).not.toContain("reaches the");
});
