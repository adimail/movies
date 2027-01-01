import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence } from "framer-motion";
import * as m from "framer-motion/m";
import { Bookmark, ChevronDown, Star } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { isSceneBlocked, useMovieStore } from "../store";
import { SCORE_KEYS, type SpatialMovie } from "../types";
import { ShelfScene } from "../shelf/ShelfScene";
import { genreLabel } from "../utils/filterUtils";
import { registerOriginProvider } from "../utils/transitionOrigin";
import { NoResultsFallback } from "./NoResultsFallback";
import { Poster } from "./Poster";

const ROW_HEIGHT = 58;

const ShelfItem = memo(function ShelfItem({
  movie,
  index,
  isExpanded,
  isBookmarked,
  onToggle,
}: {
  movie: SpatialMovie;
  index: number;
  isExpanded: boolean;
  isBookmarked: boolean;
  onToggle: (movie: SpatialMovie) => void;
}) {
  return (
    <div className="shelf-item" data-expanded={isExpanded || undefined}>
      <div className="shelf-item-head">
        <button type="button" aria-expanded={isExpanded} onClick={() => onToggle(movie)}>
          <span style={{ width: "1.75rem", flexShrink: 0, color: "var(--ink-3)", fontSize: "0.75rem" }}>
            {index + 1}
          </span>
          <span className="truncate-line">{movie.title}</span>
          {movie.favorite && (
            <Star size={12} fill="var(--gold)" color="var(--gold)" style={{ flexShrink: 0 }} />
          )}
        </button>
        <button
          type="button"
          className="ghost-btn"
          aria-label={`Bookmark ${movie.title}`}
          aria-pressed={isBookmarked}
          onClick={() => useMovieStore.getState().toggleBookmark(movie.id)}
        >
          <Bookmark size={15} fill={isBookmarked ? "currentColor" : "none"} />
        </button>
        <ChevronDown size={16} className="chevron" aria-hidden />
      </div>

      {isExpanded && (
        <div className="shelf-item-more">
          <div
            style={{
              position: "relative",
              flexShrink: 0,
              width: "6.5rem",
              aspectRatio: "2 / 3",
              overflow: "hidden",
              borderRadius: 6,
            }}
          >
            <Poster movie={movie} sizes="6.5rem" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p
              style={{
                margin: "0 0 1rem",
                fontFamily: "var(--serif)",
                fontSize: "0.9375rem",
                fontStyle: "italic",
                lineHeight: 1.6,
                color: "var(--ink-2)",
              }}
            >
              “{movie.description}”
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(10rem, 1fr))",
                gap: "0.4rem 1.5rem",
              }}
            >
              {SCORE_KEYS.map((key, i) => (
                <div
                  key={key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.75rem",
                    color: movie.scores[i] >= 7 ? "#f0c27e" : "var(--ink-3)",
                    textTransform: "capitalize",
                  }}
                >
                  <span>{genreLabel(key)}</span>
                  <span>{movie.scores[i]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export function MovieShelfView({ movies }: { movies: SpatialMovie[] }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ShelfScene | null>(null);

  const { bookmarkedMovieIds, isMobile, reduceMotion, jumpTargetMovieId } = useMovieStore(
    useShallow((s) => ({
      bookmarkedMovieIds: s.bookmarkedMovieIds,
      isMobile: s.isMobile,
      reduceMotion: s.settings.reduceMotion,
      jumpTargetMovieId: s.jumpTargetMovieId,
    }))
  );
  const bookmarks = useMemo(() => new Set(bookmarkedMovieIds), [bookmarkedMovieIds]);
  const [pulledOut, setPulledOut] = useState<SpatialMovie | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const isEmpty = movies.length === 0;

  useEffect(() => {
    // Created here rather than in JSX: a canvas whose WebGL context was disposed cannot be reused,
    // and React replays effects in development.
    const stage = stageRef.current!;
    const canvas = document.createElement("canvas");
    stage.prepend(canvas);
    const scene = new ShelfScene(
      stage,
      canvas,
      {
        onSelect: setPulledOut,
        onOpen: (movie) => useMovieStore.getState().setSelectedMovieId(movie.id),
      },
      useMovieStore.getState().settings.reduceMotion
    );
    sceneRef.current = scene;
    const unregister = registerOriginProvider({
      rect: (movieId) => scene.rect(movieId),
      setLifted: (movieId, lifted) => scene.setLifted(movieId, lifted),
    });
    return () => {
      unregister();
      scene.dispose();
      canvas.remove();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => sceneRef.current?.setMovies(movies), [movies]);
  useEffect(() => sceneRef.current?.setReduceMotion(reduceMotion), [reduceMotion]);

  // Search, bookmarks and Space all end up here: bring the case forward, then open it if asked to.
  useEffect(() => {
    if (!jumpTargetMovieId || !sceneRef.current?.selectMovie(jumpTargetMovieId)) return;
    pageRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    const { openDetailsOnJump } = useMovieStore.getState();
    const timer = setTimeout(
      () => {
        const state = useMovieStore.getState();
        if (state.jumpTargetMovieId !== jumpTargetMovieId) return;
        if (openDetailsOnJump) state.setSelectedMovieId(jumpTargetMovieId);
        state.setJumpTargetMovieId(null);
      },
      reduceMotion ? 50 : 950
    );
    return () => clearTimeout(timer);
  }, [jumpTargetMovieId, movies, reduceMotion]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isSceneBlocked() || document.activeElement?.matches("input, textarea")) return;
      const scene = sceneRef.current;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        scene?.step(e.key === "ArrowRight" ? 1 : -1);
      } else if (e.key === "Enter" && scene?.selectedMovie) {
        if (document.activeElement?.matches("button, a")) return;
        useMovieStore.getState().setSelectedMovieId(scene.selectedMovie.id);
      } else if (e.key === "Escape") {
        scene?.clearSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useLayoutEffect(() => {
    const measure = () => setScrollMargin(listRef.current?.offsetTop ?? 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stageRef.current!);
    return () => observer.disconnect();
  }, [isEmpty]);

  const virtualizer = useVirtualizer({
    count: movies.length,
    getScrollElement: () => pageRef.current,
    estimateSize: () => ROW_HEIGHT,
    scrollMargin,
    overscan: 6,
    getItemKey: (index) => movies[index].id,
  });

  const onToggle = useMemo(
    () => (movie: SpatialMovie) => {
      setExpandedId((current) => (current === movie.id ? null : movie.id));
      sceneRef.current?.selectMovie(movie.id);
    },
    []
  );

  return (
    <div
      ref={pageRef}
      data-shelf-page
      className="view-enter scroll-thin"
      style={{ height: "100%", overflowY: "auto" }}
    >
      <div style={{ position: "relative", paddingTop: isEmpty ? "4.5rem" : 0 }}>
        <div ref={stageRef} className="shelf-stage" style={{ display: isEmpty ? "none" : undefined }}>
          <AnimatePresence>
            {pulledOut && (
              <m.div
                key={pulledOut.id}
                className="shelf-label"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0, transition: { delay: 0.18, duration: 0.35 } }}
                exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
              >
                {pulledOut.favorite && (
                  <Star size={13} fill="var(--gold)" color="var(--gold)" style={{ flexShrink: 0 }} />
                )}
                <span className="truncate-line">{pulledOut.title}</span>
                <button
                  type="button"
                  onClick={() => useMovieStore.getState().setSelectedMovieId(pulledOut.id)}
                >
                  Details
                </button>
              </m.div>
            )}
          </AnimatePresence>
        </div>

        {isEmpty ? (
          <NoResultsFallback />
        ) : (
          <div
            style={{
              maxWidth: "52rem",
              margin: "0 auto",
              padding: isMobile ? "1.75rem 1rem 4rem" : "2.25rem 2rem 4rem",
            }}
          >
            <h2
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                margin: "0 0 1.25rem",
                fontFamily: "var(--serif)",
                fontSize: isMobile ? "1.4rem" : "1.75rem",
                fontWeight: "normal",
                fontStyle: "italic",
              }}
            >
              Movie shelf
              <span
                style={{
                  color: "var(--ink-3)",
                  fontFamily: "var(--mono)",
                  fontSize: "0.8125rem",
                  fontStyle: "normal",
                }}
              >
                {movies.length} {movies.length === 1 ? "movie" : "movies"}
              </span>
            </h2>

            <div ref={listRef} style={{ position: "relative", height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((row) => {
                const movie = movies[row.index];
                return (
                  <div
                    key={row.key}
                    data-index={row.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      paddingBottom: "0.5rem",
                      transform: `translateY(${row.start - scrollMargin}px)`,
                    }}
                  >
                    <ShelfItem
                      movie={movie}
                      index={row.index}
                      isExpanded={expandedId === movie.id}
                      isBookmarked={bookmarks.has(movie.id)}
                      onToggle={onToggle}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
