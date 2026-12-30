// What scripts/screens.ts reads from a page: the texts and buttons that a visitor sees, and which of them lie over each other.

type Box = { left: number; top: number; right: number; bottom: number };
/** `boxes` has one box per line. `button` is the number of the button around it. `body` is false for the site's name, the header and the headline. */
export type Text = { words: string; boxes: Box[]; block: number; button: number; body: boolean };
export type Button = { words: string; box: Box };
export type Seen = { texts: Text[]; buttons: Button[] };

/** Runs in the page, so it can use nothing from around it. */
export function lookAt(): Seen {
  const view = document.querySelector("[data-view]")!;
  view.scrollTo({ top: 0, behavior: "instant" });
  const open = view.querySelector("dialog:modal") ?? view; // a dialog is meant to lie over the rest, and nothing around it cuts it off
  const words = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 40);
  const shown = (element: Element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** In a closed <details> only the summary shows, but the element around the rest says that it is visible. */
  const folded = (element: Element) => !element.closest("summary") && !!element.closest("details:not([open])");
  /** What of a box is left inside the elements around it that cut off what sticks out. The page itself scrolls, so it cuts nothing. */
  const cut = ({ left, top, right, bottom }: Box, element: Element): Box | undefined => {
    for (let around: Element | null = element; around && around !== open; around = around.parentElement) {
      const { overflowX, overflowY, clipPath } = getComputedStyle(around);
      const edge = around.getBoundingClientRect();
      if (clipPath !== "none" && edge.width <= 1) return undefined; // for screen readers only
      if (overflowX !== "visible") [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (overflowY !== "visible") [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : undefined;
  };

  const keys = [...open.querySelectorAll("button, a, [role=button], select, input:not([type=file])")].filter(shown);
  const buttons = keys.flatMap((key) => {
    const box = cut(key.getBoundingClientRect(), key);
    return box ? [{ key, words: words(key.textContent || key.ariaLabel || ""), box }] : [];
  });
  const numberOf = (element: Element) => buttons.findIndex(({ key }) => key.contains(element));

  const blocks: Element[] = [];
  const texts: Text[] = [];
  const walk = document.createTreeWalker(open, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const element = node.parentElement!;
    if (!words(node.textContent!) || !shown(element) || folded(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].flatMap((box) => cut(box, element) ?? []);
    if (!boxes.length) continue;
    let block = element;
    while (getComputedStyle(block).display.startsWith("inline") && block.parentElement) block = block.parentElement;
    if (!blocks.includes(block)) blocks.push(block);
    texts.push({ words: words(node.textContent!), boxes, block: blocks.indexOf(block), button: numberOf(element), body: !element.closest("header, h1") });
  }
  return { texts, buttons: buttons.map(({ words, box }) => ({ words, box })) };
}

/** The texts that lie over a button or another text, as "text" over "text". */
export function overlaps({ texts, buttons }: Seen): string[] {
  // A line's box is higher than its letters.
  const letters = ({ left, top, right, bottom }: Box): Box => ({ left, right, top: top + (bottom - top) * 0.2, bottom: bottom - (bottom - top) * 0.2 });
  const near = 1;
  const meet = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > near && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > near;
  const found = new Set<string>();
  texts.forEach((text, n) => {
    const lines = text.boxes.map(letters);
    for (const [i, button] of buttons.entries()) if (i !== text.button && lines.some((line) => meet(line, button.box))) found.add(`"${text.words}" and the button "${button.words}"`);
    for (const other of texts.slice(n + 1)) if (other.block !== text.block && lines.some((line) => other.boxes.map(letters).some((box) => meet(line, box)))) found.add(`"${text.words}" and "${other.words}"`);
  });
  return [...found];
}
