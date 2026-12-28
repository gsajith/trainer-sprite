/**
 * Nothing on /screens reaches outside: no mail, no sign-out, no deletion, no checkout. This swallows the click
 * on every button of another page or of the account menu, and on the machine's pack keys. The browser still shows
 * the press.
 */
export function stay(event: { target: EventTarget; preventDefault: () => void; stopPropagation: () => void }, onPage: boolean) {
  const key = (event.target as Element).closest("button");
  if (key && !key.hasAttribute("popovertarget") && (onPage || key.closest("[popover]") || key.closest("[data-buy]"))) {
    event.preventDefault();
    event.stopPropagation();
  }
}
