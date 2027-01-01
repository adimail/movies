import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { usePresence } from "framer-motion";
import { Bookmark, Check, ChevronLeft, ChevronRight, Share2, Star, X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { useMovieStore } from "../store";
import { SCORE_KEYS, type SpatialMovie } from "../types";
import { genreLabel } from "../utils/filterUtils";
import { posterUrl, TEXTURE_WIDTH } from "../utils/posters";
import { originRect, setOriginLifted, type ScreenRect } from "../utils/transitionOrigin";
import { Poster } from "./Poster";

interface MovieDetailProps {
  movie: SpatialMovie;
  allMovies: SpatialMovie[];
  /** The list the arrow keys step through. */
  siblings: SpatialMovie[];
}

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const OPEN_MS = 520;
const CLOSE_MS = 380;
const DISMISS_DISTANCE = 130;
const DISMISS_VELOCITY = 0.55;

/**
 * Keyframe that makes an element laid out at `to` look exactly like it sits at `from`.
 * It scales uniformly and clips the difference, so artwork never looks squashed on the way.
 */
function poseAt(from: ScreenRect, to: ScreenRect, radius: number): Keyframe {
  const scale = Math.max(from.width / to.width, from.height / to.height);
  const clipX = Math.max(0, (to.width - from.width / scale) / 2);
  const clipY = Math.max(0, (to.height - from.height / scale) / 2);
  return {
    transform: `translate(${from.left - clipX * scale - to.left}px, ${from.top - clipY * scale - to.top}px) scale(${scale})`,
    clipPath: `inset(${clipY}px ${clipX}px round ${radius / scale}px)`,
  };
}

const atRest = (radius: number): Keyframe => ({
  transform: "translate(0px, 0px) scale(1)",
  clipPath: `inset(0px 0px round ${radius}px)`,
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function MovieDetail({ movie, allMovies, siblings }: MovieDetailProps) {
  const [isPresent, safeToRemove] = usePresence();
  const { setSelectedMovieId, toggleBookmark, isMobile, isBookmarked, reduceMotion } = useMovieStore(
    useShallow((s) => ({
      setSelectedMovieId: s.setSelectedMovieId,
      toggleBookmark: s.toggleBookmark,
      isMobile: s.isMobile,
      isBookmarked: s.bookmarkedMovieIds.includes(movie.id),
      reduceMotion: s.settings.reduceMotion,
    }))
  );
  const [copied, setCopied] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLButtonElement>(null);
  const flyerRef = useRef<HTMLImageElement>(null);

  const close = useCallback(() => setSelectedMovieId(null), [setSelectedMovieId]);

  // Opening: the poster lifts off the card, grid cell or shelf it was on and lands in the panel.
  useLayoutEffect(() => {
    const panel = panelRef.current!;
    const poster = posterRef.current!;
    const flyer = flyerRef.current!;
    const origin = reduceMotion ? null : originRect(movie.id);
    const animations = [
      backdropRef.current!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" }),
      panel.animate(
        origin
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 0, transform: "translateY(28px) scale(0.97)" }, { opacity: 1, transform: "none" }],
        { duration: origin ? 380 : 420, easing: EASE }
      ),
    ];
    if (!origin) return () => animations.forEach((animation) => animation.cancel());

    let cancelled = false;
    const land = () => {
      poster.style.visibility = "";
      flyer.style.visibility = "hidden";
      setOriginLifted(movie.id, false);
    };
    poster.style.visibility = "hidden";

    // The image is almost always cached by now; if it is not, do not hold the transition up for it.
    Promise.race([flyer.decode().catch(() => {}), wait(140)]).then(() => {
      if (cancelled) return;
      if (!flyer.complete || flyer.naturalWidth === 0) return land();
      const target = poster.getBoundingClientRect();
      const radius = isMobile ? 0 : 14;
      Object.assign(flyer.style, {
        left: `${target.left}px`,
        top: `${target.top}px`,
        width: `${target.width}px`,
        height: `${target.height}px`,
        visibility: "visible",
      });
      setOriginLifted(movie.id, true);
      const flight = flyer.animate([poseAt(origin, target, 8), atRest(radius)], {
        duration: OPEN_MS,
        easing: EASE,
        fill: "both",
      });
      animations.push(flight);
      flight.onfinish = land;
    });

    return () => {
      cancelled = true;
      animations.forEach((animation) => animation.cancel());
      land();
    };
    // Runs once per opening; stepping to another movie while open must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing: the same trip in reverse, back to wherever the poster lives now.
  useLayoutEffect(() => {
    if (isPresent) return;
    const panel = panelRef.current!;
    const poster = posterRef.current!;
    const flyer = flyerRef.current!;
    const from = poster.getBoundingClientRect();
    const target = reduceMotion ? null : originRect(movie.id);
    const canFly =
      target !== null && flyer.complete && flyer.naturalWidth > 0 && from.bottom > 40;

    backdropRef.current!.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: canFly ? CLOSE_MS : 260,
      easing: "ease-in-out",
      fill: "forwards",
    });
    const offset = new DOMMatrix(getComputedStyle(panel).transform).m42;
    const fade = panel.animate(
      canFly
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: `translateY(${offset}px)` },
            { opacity: 0, transform: `translateY(${offset + 40}px) scale(0.98)` },
          ],
      { duration: canFly ? 180 : 240, easing: "ease-out", fill: "forwards" }
    );

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setOriginLifted(movie.id, false);
      // Give the scene a frame to draw the poster back before its double disappears.
      requestAnimationFrame(() => requestAnimationFrame(() => safeToRemove()));
    };
    if (!canFly) {
      fade.onfinish = finish;
      return finish;
    }

    poster.style.visibility = "hidden";
    Object.assign(flyer.style, {
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      visibility: "visible",
    });
    setOriginLifted(movie.id, true);
    flyer.animate([atRest(isMobile ? 0 : 14), poseAt(target, from, 8)], {
      duration: CLOSE_MS,
      easing: "cubic-bezier(0.5, 0, 0.1, 1)",
      fill: "both",
    }).onfinish = finish;
    return finish;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);

  const position = siblings.findIndex((sibling) => sibling.id === movie.id);
  const canStep = position !== -1 && siblings.length > 1;
  const step = useCallback(
    (by: number) => {
      if (!canStep) return;
      setIsZoomed(false);
      setSelectedMovieId(siblings[(position + by + siblings.length) % siblings.length].id);
    },
    [canStep, position, siblings, setSelectedMovieId]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step]);

  // Neighbours are fetched ahead so stepping through the list never waits for artwork.
  useEffect(() => {
    if (!canStep) return;
    for (const by of [1, -1]) {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = posterUrl(
        siblings[(position + by + siblings.length) % siblings.length].posterUrl,
        TEXTURE_WIDTH
      );
    }
  }, [canStep, position, siblings]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, []);

  useSwipeToDismiss(panelRef, backdropRef, isMobile, close);

  const share = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("movie", movie.title);
    if (allMovies.filter((other) => other.title === movie.title).length > 1) {
      url.searchParams.set("id", movie.id);
    }
    try {
      if (navigator.share) {
        await navigator.share({
          title: movie.title,
          text: `Check out this movie: ${movie.title}`,
          url: url.toString(),
        });
      } else {
        await navigator.clipboard.writeText(url.toString());
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // The share sheet was dismissed, or clipboard access was refused.
    }
  };

  const small = posterUrl(movie.posterUrl, TEXTURE_WIDTH);

  return (
    <div
      className="detail"
      role="dialog"
      aria-modal="true"
      aria-label={movie.title}
      onClick={(e) => {
        if (!panelRef.current?.contains(e.target as Node)) close();
      }}
    >
      <div ref={backdropRef} className="detail-backdrop">
        <img key={movie.id} src={posterUrl(movie.posterUrl, 185)} crossOrigin="anonymous" alt="" />
      </div>

      {canStep && (
        <>
          <button
            type="button"
            className="icon-btn detail-nav"
            style={{ left: "1.5rem" }}
            aria-label="Previous movie"
            onClick={(e) => {
              e.stopPropagation();
              step(-1);
            }}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="icon-btn detail-nav"
            style={{ right: "1.5rem" }}
            aria-label="Next movie"
            onClick={(e) => {
              e.stopPropagation();
              step(1);
            }}
          >
            <ChevronRight size={20} />
          </button>
        </>
      )}

      <div ref={panelRef} className="detail-panel scroll-thin" tabIndex={-1}>
        <button
          ref={posterRef}
          type="button"
          className="detail-poster"
          aria-label="Enlarge poster"
          onClick={() => setIsZoomed(true)}
        >
          <Poster
            key={movie.id}
            movie={movie}
            sizes="(max-width: 767px) 100vw, 27rem"
            alt={`${movie.title} poster`}
            progressive
          />
        </button>

        <div className="detail-actions">
          <button type="button" className="icon-btn" aria-label="Share" onClick={share}>
            <span key={String(copied)} className="icon-swap">
              {copied ? <Check size={17} color="#34d399" /> : <Share2 size={17} />}
            </span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Bookmark"
            aria-pressed={isBookmarked}
            onClick={() => toggleBookmark(movie.id)}
          >
            <span key={String(isBookmarked)} className="icon-swap">
              <Bookmark size={17} fill={isBookmarked ? "currentColor" : "none"} />
            </span>
          </button>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>

        <div key={movie.id} className="detail-info scroll-thin">
          {movie.favorite && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                marginBottom: "0.7rem",
                color: "var(--gold)",
                fontSize: "0.8125rem",
              }}
            >
              <Star size={13} fill="currentColor" />
              Favorite
            </div>
          )}
          <h1 className="detail-title" style={{ "--i": 1 } as CSSProperties}>
            {movie.title}
          </h1>
          <p className="detail-quote" style={{ "--i": 2 } as CSSProperties}>
            “{movie.description}”
          </p>
          <div className="score-grid" style={{ "--i": 3 } as CSSProperties}>
            {SCORE_KEYS.map((key, i) => {
              const value = movie.scores[i];
              return (
                <div
                  key={key}
                  className="score"
                  data-high={value >= 7 || undefined}
                  style={{ "--v": value / 10, "--i": i } as CSSProperties}
                >
                  <span>{genreLabel(key)}</span>
                  <span>{value}</span>
                  <div className="score-track">
                    <div className="score-fill" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <img
        ref={flyerRef}
        className="flyer"
        src={small}
        crossOrigin="anonymous"
        alt=""
        style={{ visibility: "hidden" }}
      />

      {isZoomed && (
        <PosterZoom movie={movie} fromRef={posterRef} onClosed={() => setIsZoomed(false)} />
      )}
    </div>
  );
}

/** Full-height poster that grows out of the panel and folds back into it. */
function PosterZoom({
  movie,
  fromRef,
  onClosed,
}: {
  movie: SpatialMovie;
  fromRef: React.RefObject<HTMLButtonElement | null>;
  onClosed: () => void;
}) {
  const shadeRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const source = fromRef.current!.getBoundingClientRect();
    const options = { duration: 420, easing: EASE };
    const animations = [
      shadeRef.current!.animate([{ opacity: 0 }, { opacity: 1 }], options),
      frame.animate([poseAt(source, frame.getBoundingClientRect(), 0), atRest(10)], options),
    ];
    return () => animations.forEach((animation) => animation.cancel());
  }, [fromRef]);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const frame = frameRef.current!;
    const source = fromRef.current!.getBoundingClientRect();
    const options = { duration: 320, easing: "cubic-bezier(0.5, 0, 0.1, 1)", fill: "forwards" as const };
    shadeRef.current!.animate([{ opacity: 1 }, { opacity: 0 }], options);
    frame.animate([atRest(10), poseAt(source, frame.getBoundingClientRect(), 0)], options).onfinish =
      onClosed;
  }, [fromRef, onClosed]);

  useEffect(() => {
    // Captured, so Escape folds the poster first and leaves the movie open.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [close]);

  return (
    <button
      type="button"
      className="zoom"
      aria-label="Shrink poster"
      onClick={(e) => {
        e.stopPropagation();
        close();
      }}
    >
      <div ref={shadeRef} className="zoom-shade" />
      <div
        ref={frameRef}
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          width: "min(92vw, 62dvh)",
          aspectRatio: "2 / 3",
          translate: "-50% -50%",
          transformOrigin: "0 0",
          containerType: "inline-size",
        }}
      >
        <Poster movie={movie} sizes="min(92vw, 62dvh)" alt={`${movie.title} poster`} progressive />
      </div>
    </button>
  );
}

/** Lets the sheet follow a downward drag on phones and throws it away past a threshold. */
function useSwipeToDismiss(
  panelRef: React.RefObject<HTMLDivElement | null>,
  backdropRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  onDismiss: () => void
) {
  useEffect(() => {
    const panel = panelRef.current;
    if (!enabled || !panel) return;
    let startY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;
    let offset = 0;
    let tracking = false;

    const onStart = (e: TouchEvent) => {
      tracking = panel.scrollTop <= 0 && e.touches.length === 1;
      startY = lastY = e.touches[0].clientY;
      lastTime = e.timeStamp;
      velocity = offset = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const y = e.touches[0].clientY;
      if (offset === 0 && y < startY) {
        tracking = false;
        return;
      }
      velocity = (y - lastY) / Math.max(1, e.timeStamp - lastTime);
      lastY = y;
      lastTime = e.timeStamp;
      offset = Math.max(0, y - startY);
      if (offset > 0 && e.cancelable) e.preventDefault();
      panel.style.transform = `translateY(${offset}px) scale(${1 - Math.min(0.08, offset / 4000)})`;
      panel.style.borderRadius = `${Math.min(24, offset / 5)}px`;
      backdropRef.current!.style.opacity = String(1 - Math.min(0.6, offset / 700));
    };
    const onEnd = () => {
      if (!tracking || offset === 0) return;
      tracking = false;
      if (offset > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY) {
        onDismiss();
        return;
      }
      panel.animate([{ transform: panel.style.transform }, { transform: "none" }], {
        duration: 380,
        easing: EASE,
      });
      panel.style.transform = panel.style.borderRadius = "";
      backdropRef.current!.style.opacity = "";
    };

    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: false });
    panel.addEventListener("touchend", onEnd);
    panel.addEventListener("touchcancel", onEnd);
    return () => {
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, panelRef, backdropRef, onDismiss]);
}
