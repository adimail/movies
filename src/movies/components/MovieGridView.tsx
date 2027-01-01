import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Bookmark, Star } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { useMovieStore } from "../store";
import type { SpatialMovie } from "../types";
import { topGenres } from "../utils/filterUtils";
import { registerOriginProvider } from "../utils/transitionOrigin";
import { NoResultsFallback } from "./NoResultsFallback";
import { Poster } from "./Poster";

const DESKTOP = { padding: 32, gap: 28, caption: 56, minColumn: 190 };
const MOBILE = { padding: 16, gap: 14, caption: 56, minColumn: 0 };
/** Clears the top bar. */
const PADDING_TOP = 84;
const MAX_TILT = 9;

/** Survives switching views, so coming back lands on the same row. */
let savedOffset = 0;

const GridCard = memo(function GridCard({
  movie,
  isBookmarked,
  sizes,
}: {
  movie: SpatialMovie;
  isBookmarked: boolean;
  sizes: string;
}) {
  const genres = useMemo(() => topGenres(movie, 2).join(", "), [movie]);
  return (
    <article
      className="movie-card"
      data-movie-id={movie.id}
      data-favorite={movie.favorite || undefined}
    >
      <div className="movie-card-body">
        <Poster movie={movie} sizes={sizes} />
        <div className="movie-card-glare" />
        <button
          type="button"
          className="movie-card-open"
          aria-label={`Open ${movie.title}`}
          onClick={() => useMovieStore.getState().setSelectedMovieId(movie.id)}
        />
        <button
          type="button"
          className="movie-card-bookmark"
          aria-label={`Bookmark ${movie.title}`}
          aria-pressed={isBookmarked}
          onClick={() => useMovieStore.getState().toggleBookmark(movie.id)}
        >
          <Bookmark size={15} fill={isBookmarked ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="movie-card-caption">
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8125rem" }}>
          <span className="truncate-line">{movie.title}</span>
          {movie.favorite && (
            <Star size={11} fill="var(--gold)" color="var(--gold)" style={{ flexShrink: 0 }} />
          )}
        </div>
        <div
          className="truncate-line"
          style={{
            marginTop: "0.15rem",
            color: "var(--ink-3)",
            fontSize: "0.75rem",
            textTransform: "capitalize",
          }}
        >
          {genres}
        </div>
      </div>
    </article>
  );
});

export function MovieGridView({ movies }: { movies: SpatialMovie[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { selectedMovieId, jumpTargetMovieId, bookmarkedMovieIds, isMobile, reduceMotion } =
    useMovieStore(
      useShallow((s) => ({
        selectedMovieId: s.selectedMovieId,
        jumpTargetMovieId: s.jumpTargetMovieId,
        bookmarkedMovieIds: s.bookmarkedMovieIds,
        isMobile: s.isMobile,
        reduceMotion: s.settings.reduceMotion,
      }))
    );
  const bookmarks = useMemo(() => new Set(bookmarkedMovieIds), [bookmarkedMovieIds]);

  useLayoutEffect(() => {
    const element = scrollRef.current!;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { padding, gap, caption, minColumn } = isMobile ? MOBILE : DESKTOP;
  const available = Math.max(160, width - padding * 2);
  const columns = isMobile ? 2 : Math.max(2, Math.floor((available + gap) / (minColumn + gap)));
  const columnWidth = (available - (columns - 1) * gap) / columns;
  const rowHeight = Math.round(columnWidth * 1.5 + caption + gap);
  const sizes = `${Math.round(columnWidth)}px`;

  const virtualizer = useVirtualizer({
    count: width > 0 ? Math.ceil(movies.length / columns) : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 2,
    paddingStart: PADDING_TOP,
    paddingEnd: 40,
    initialOffset: savedOffset,
  });

  useLayoutEffect(() => virtualizer.measure(), [virtualizer, rowHeight]);

  const isReady = width > 0;
  useLayoutEffect(() => {
    const element = scrollRef.current!;
    if (isReady) element.scrollTop = savedOffset;
    const remember = () => {
      savedOffset = element.scrollTop;
    };
    element.addEventListener("scroll", remember, { passive: true });
    return () => element.removeEventListener("scroll", remember);
  }, [isReady]);

  // A new filter is a new list; start at its top.
  const shownMovies = useRef(movies);
  useEffect(() => {
    if (shownMovies.current === movies) return;
    shownMovies.current = movies;
    if (!useMovieStore.getState().jumpTargetMovieId) scrollRef.current!.scrollTop = 0;
  }, [movies]);

  // Glide to a requested movie, let it flash, then open it.
  useEffect(() => {
    if (!jumpTargetMovieId || !isReady) return;
    const index = movies.findIndex((movie) => movie.id === jumpTargetMovieId);
    if (index === -1) return;
    const element = scrollRef.current!;
    const top = Math.max(
      0,
      PADDING_TOP + Math.floor(index / columns) * rowHeight - (element.clientHeight - rowHeight) / 2
    );
    const distance = top - element.scrollTop;
    const leap = element.clientHeight * 1.5;
    // Far targets start close by: a long smooth scroll would only show a blur of loading posters.
    if (Math.abs(distance) > leap) element.scrollTop = top - Math.sign(distance) * leap;
    element.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });

    let settled = false;
    const arrive = () => {
      if (settled) return;
      settled = true;
      const state = useMovieStore.getState();
      if (state.jumpTargetMovieId !== jumpTargetMovieId) return;
      if (state.openDetailsOnJump) state.setSelectedMovieId(jumpTargetMovieId);
      state.setJumpTargetMovieId(null);
    };
    const find = () =>
      element.querySelector<HTMLElement>(`[data-movie-id="${CSS.escape(jumpTargetMovieId)}"]`);
    let lastTop = -1;
    let still = 0;
    const timer = setInterval(() => {
      still = element.scrollTop === lastTop ? still + 1 : 0;
      lastTop = element.scrollTop;
      if (still === 1) {
        const card = find();
        card?.setAttribute("data-found", "");
        setTimeout(() => card?.removeAttribute("data-found"), 1200);
      }
      if (still >= 4) arrive();
    }, 60);
    return () => clearInterval(timer);
  }, [jumpTargetMovieId, movies, columns, rowHeight, isReady, reduceMotion]);

  // While stepping through movies in the detail view, keep the current one on screen behind it,
  // so closing always has a card to return to.
  const lastSelected = useRef(selectedMovieId);
  useEffect(() => {
    const isStepping = lastSelected.current !== null && selectedMovieId !== null;
    lastSelected.current = selectedMovieId;
    const index = isStepping ? movies.findIndex((movie) => movie.id === selectedMovieId) : -1;
    if (index === -1) return;
    const element = scrollRef.current!;
    const rowTop = PADDING_TOP + Math.floor(index / columns) * rowHeight;
    element.scrollTop = rowTop - (element.clientHeight - rowHeight) / 2;
  }, [selectedMovieId, movies, columns, rowHeight]);

  useEffect(() => {
    const find = (movieId: string) =>
      scrollRef.current?.querySelector<HTMLElement>(
        `[data-movie-id="${CSS.escape(movieId)}"] .movie-card-body`
      );
    return registerOriginProvider({
      rect: (movieId) => find(movieId)?.getBoundingClientRect() ?? null,
      setLifted: (movieId, lifted) => {
        const body = find(movieId);
        if (body) body.style.visibility = lifted ? "hidden" : "";
      },
    });
  }, []);

  useCardTilt(scrollRef, !isMobile, reduceMotion ? 0 : MAX_TILT);

  const rowsShown = virtualizer.getVirtualItems();

  return (
    <div
      ref={scrollRef}
      className="view-enter scroll-thin"
      style={{ height: "100%", overflowY: "auto", overscrollBehavior: "contain" }}
    >
      {movies.length === 0 ? (
        <NoResultsFallback />
      ) : (
        <div style={{ position: "relative", height: virtualizer.getTotalSize() }}>
          {rowsShown.map((row) => (
            <div
              key={row.key}
              style={{
                position: "absolute",
                top: 0,
                left: padding,
                right: padding,
                display: "grid",
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                columnGap: gap,
                transform: `translateY(${row.start}px)`,
              }}
            >
              {movies.slice(row.index * columns, (row.index + 1) * columns).map((movie) => (
                <GridCard
                  key={movie.id}
                  movie={movie}
                  isBookmarked={bookmarks.has(movie.id)}
                  sizes={sizes}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tilts the card under the mouse towards it. One delegated listener, one style write per frame. */
function useCardTilt(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  maxTilt: number
) {
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !enabled) return;
    let card: HTMLElement | null = null;
    let bounds: DOMRect | null = null;
    let frame = 0;
    let x = 0;
    let y = 0;

    const release = () => {
      if (!card) return;
      card.removeAttribute("data-tilting");
      card.style.removeProperty("--rx");
      card.style.removeProperty("--ry");
      card = bounds = null;
    };
    const apply = () => {
      frame = 0;
      if (!card || !bounds) return;
      const u = Math.max(0, Math.min(1, (x - bounds.left) / bounds.width));
      const v = Math.max(0, Math.min(1, (y - bounds.top) / bounds.height));
      card.style.setProperty("--rx", `${((0.5 - v) * 2 * maxTilt).toFixed(2)}deg`);
      card.style.setProperty("--ry", `${((u - 0.5) * 2 * maxTilt).toFixed(2)}deg`);
      card.style.setProperty("--gx", `${(u * 100).toFixed(1)}%`);
      card.style.setProperty("--gy", `${(v * 100).toFixed(1)}%`);
    };
    const onMove = (e: PointerEvent) => {
      // A resting mouse also reports moves while the page scrolls beneath it.
      if (e.pointerType === "touch" || (e.clientX === x && e.clientY === y)) return;
      const next = (e.target as Element).closest<HTMLElement>(".movie-card-body")?.parentElement ?? null;
      if (next !== card) {
        release();
        if (next) {
          card = next;
          // The untransformed cell, so the tilt does not feed back into its own measurement.
          bounds = next.getBoundingClientRect();
          next.setAttribute("data-tilting", "");
        }
      }
      x = e.clientX;
      y = e.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    element.addEventListener("pointermove", onMove, { passive: true });
    element.addEventListener("pointerleave", release);
    element.addEventListener("scroll", release, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      release();
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerleave", release);
      element.removeEventListener("scroll", release);
    };
  }, [scrollRef, enabled, maxTilt]);
}
