/**
 * Nothing on /screens reaches outside: no mail, no sign-out, no deletion, no checkout. This swallows the click
 * on every button of another page or of the account menu, and on the machine's buy key, a button for a member
 * and a link to the sign-in for a guest. The browser still shows the press.
 */
export function stay(event: { target: EventTarget; preventDefault: () => void; stopPropagation: () => void }, onPage: boolean) {
  const key = (event.target as Element).closest("button, [data-buy] a");
  if (key && !key.hasAttribute("popovertarget") && (onPage || key.closest("[popover]") || key.closest("[data-buy]"))) {
    event.preventDefault();
    event.stopPropagation();
  }
}
