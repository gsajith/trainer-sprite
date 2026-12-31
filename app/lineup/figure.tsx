/** A loaded picture, or null when it can't be loaded. */
export const load = (url: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const picture = new Image();
    picture.onload = () => resolve(picture);
    picture.onerror = () => resolve(null);
    picture.src = url;
  });
