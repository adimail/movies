/**
 * Lets the detail view grow out of (and shrink back into) the poster that opened it, whichever
 * view that poster lives in. The active view registers how to find a movie on screen.
 */
export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OriginProvider {
  /** Where the movie's poster currently is, or null when it is not on screen. */
  rect: (movieId: string) => ScreenRect | null;
  /** Hides the poster while its double is travelling, so it looks like the same object. */
  setLifted: (movieId: string, lifted: boolean) => void;
}

let provider: OriginProvider | null = null;

export function registerOriginProvider(next: OriginProvider) {
  provider = next;
  return () => {
    if (provider === next) provider = null;
  };
}

export const originRect = (movieId: string) => {
  const rect = provider?.rect(movieId) ?? null;
  if (!rect || rect.width < 8 || rect.height < 8) return null;
  const visible =
    rect.left + rect.width > 0 &&
    rect.top + rect.height > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight;
  return visible ? rect : null;
};

export const setOriginLifted = (movieId: string, lifted: boolean) =>
  provider?.setLifted(movieId, lifted);
