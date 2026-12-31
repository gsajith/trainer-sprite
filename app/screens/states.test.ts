import { expect, test, vi } from "vitest";
import { SCREENS, showsSprite } from "./states";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

test("a state that is made of the visitor's sprite shows it, and no other", () => {
  const shown = SCREENS.filter(showsSprite).map(({ id }) => id);
  expect(shown).toEqual(["box-one", "box-making", "box-many", "done-earlier", "done", "done-wide", "done-low", "done-reload", "done-before", "done-buddy", "done-buddy-uneven", "done-buddy-apart", "done-buddies-three", "done-buddies-wide", "done-buddies-six", "guest-done", "member-done", "sprite", "sprite-other"]);
});
