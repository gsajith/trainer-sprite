import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { Edge } from "./edge";

vi.mock("./edge.module.css", () => ({ default: { edge: "edge", waits: "waits" } }));

// The styles hide a sprite that comes after `waits`.
it("holds the sprite back until its border is drawn", () => {
  expect(renderToStaticMarkup(createElement(Edge, { sprite: "/a.png", look: { ...LOOK, sticker: true } }))).toBe('<i class="waits"></i>');
});
