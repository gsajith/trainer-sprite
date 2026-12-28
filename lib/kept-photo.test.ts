// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";
import { forgetPhoto, keepPhoto, keptPhoto } from "./kept-photo";
import { shrink } from "./shrink";

const canvas = vi.fn();
vi.stubGlobal("createImageBitmap", canvas);
beforeEach(() => {
  sessionStorage.clear();
  canvas.mockClear();
});

test("a photo comes back byte for byte, and isn't made smaller a second time", async () => {
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
  expect(await keepPhoto(new Blob([bytes], { type: "image/jpeg" }), "guest")).toBe(true);
  const photo = keptPhoto("guest")!;
  expect(photo.type).toBe("image/jpeg");
  expect(new Uint8Array(await photo.arrayBuffer())).toEqual(bytes);
  expect(await shrink(photo)).toBe(photo);
  expect(canvas).not.toHaveBeenCalled(); // a file from anywhere else is drawn again, which drops its location
});

test("it is gone once it is forgotten, and nothing is made of what isn't a photo", async () => {
  await keepPhoto(new Blob(["a photo"], { type: "image/jpeg" }), "guest");
  forgetPhoto();
  expect(sessionStorage.length).toBe(0);
  expect(keptPhoto("guest")).toBeUndefined();
  sessionStorage.setItem("photo", "guest https://example.com/a.jpg");
  expect(keptPhoto("guest")).toBeUndefined();
});

test("only its owner gets it", async () => {
  await keepPhoto(new Blob(["a photo"], { type: "image/jpeg" }), "ada@example.com");
  for (const other of ["guest", "bob@example.com", "ada@example.co"]) expect(keptPhoto(other)).toBeUndefined();
  expect(await keptPhoto("ada@example.com")!.text()).toBe("a photo");
});

test("a full storage loses the photo and nothing else", async () => {
  const setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  vi.stubGlobal("sessionStorage", { setItem });
  expect(await keepPhoto(new Blob(["a photo"], { type: "image/jpeg" }), "guest")).toBe(false);
});
