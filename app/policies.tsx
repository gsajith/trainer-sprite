/** In a new tab, because leaving the home page loses the chosen photo. It knows its opener, so that "Back" there can close it. */
export const Policies = () => (
  <nav aria-label="Policies">
    <a href="/privacy" target="_blank" rel="opener">
      Privacy
    </a>
    <a href="/terms" target="_blank" rel="opener">
      Terms
    </a>
  </nav>
);
