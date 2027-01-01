import { memo, useState, type SyntheticEvent } from "react";
import type { Movie } from "../types";
import { posterSrcSet, posterUrl, TEXTURE_WIDTH } from "../utils/posters";

interface PosterProps {
  movie: Movie;
  /** CSS `sizes`, so the browser can pick the smallest file that still looks sharp. */
  sizes: string;
  alt?: string;
  /** Shows the small, probably cached file first and a sharper one on top when it arrives. */
  progressive?: boolean;
}

/** Posters that arrive within this time were cached, and just appear instead of fading in. */
const FAST_LOAD_MS = 120;
const mountedAt = new WeakMap<HTMLImageElement, number>();

// Marking the element directly avoids one React render per loaded image.
const markLoaded = (event: SyntheticEvent<HTMLImageElement>) => {
  const image = event.currentTarget;
  const elapsed = performance.now() - (mountedAt.get(image) ?? 0);
  image.dataset.loaded = elapsed < FAST_LOAD_MS ? "fast" : "";
};
const trackMount = (image: HTMLImageElement | null) => {
  if (!image) return;
  mountedAt.set(image, performance.now());
  if (image.complete && image.naturalWidth > 0) image.dataset.loaded = "fast";
};

/**
 * Posters are requested with CORS so the copy the browser caches is also usable as a 3D texture.
 * Hosts that refuse get a plain request, and dead links fall back to a typeset cover.
 */
export const Poster = memo(function Poster({ movie, sizes, alt = "", progressive }: PosterProps) {
  const [attempt, setAttempt] = useState(0);

  if (attempt === 2) {
    return (
      <div className="poster">
        <div className="poster-fallback">{movie.title}</div>
      </div>
    );
  }

  const resized = attempt === 0;
  const shared = {
    crossOrigin: resized ? ("anonymous" as const) : undefined,
    decoding: "async" as const,
    draggable: false,
    ref: trackMount,
    onLoad: markLoaded,
  };

  return (
    <div className="poster">
      <img
        key={`base-${attempt}`}
        {...shared}
        src={resized ? posterUrl(movie.posterUrl, TEXTURE_WIDTH) : movie.posterUrl}
        srcSet={resized && !progressive ? posterSrcSet(movie.posterUrl) : undefined}
        sizes={sizes}
        alt={alt}
        onError={() => setAttempt(attempt + 1)}
      />
      {progressive && resized && (
        <img
          key="sharp"
          {...shared}
          src={posterUrl(movie.posterUrl, 780)}
          srcSet={posterSrcSet(movie.posterUrl)}
          sizes={sizes}
          alt=""
        />
      )}
    </div>
  );
});
