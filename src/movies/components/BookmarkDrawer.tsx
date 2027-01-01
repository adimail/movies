import { useCallback, useMemo } from "react";
import { AnimatePresence } from "framer-motion";
import * as m from "framer-motion/m";
import { Trash2 } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { useMovieStore } from "../store";
import type { SpatialMovie } from "../types";
import { goToMovie, topGenres } from "../utils/filterUtils";
import { Panel } from "./Panel";
import { Poster } from "./Poster";

export function BookmarkDrawer({ movies }: { movies: SpatialMovie[] }) {
  const { bookmarkedMovieIds, setBookmarkDrawerOpen, toggleBookmark, isMobile } = useMovieStore(
    useShallow((s) => ({
      bookmarkedMovieIds: s.bookmarkedMovieIds,
      setBookmarkDrawerOpen: s.setBookmarkDrawerOpen,
      toggleBookmark: s.toggleBookmark,
      isMobile: s.isMobile,
    }))
  );
  const close = useCallback(() => setBookmarkDrawerOpen(false), [setBookmarkDrawerOpen]);

  const bookmarked = useMemo(() => {
    const byId = new Map(movies.map((movie) => [movie.id, movie]));
    return bookmarkedMovieIds.flatMap((id) => byId.get(id) ?? []);
  }, [movies, bookmarkedMovieIds]);

  return (
    <Panel
      title="Bookmarks"
      aside={<span style={{ color: "var(--ink-3)" }}>{bookmarked.length}</span>}
      anchorId="bookmark-btn"
      onClose={close}
      style={{ right: isMobile ? "0.75rem" : "6.75rem" }}
    >
      {bookmarked.length === 0 && (
        <p style={{ margin: 0, padding: "1rem 0", fontSize: "0.8125rem", color: "var(--ink-3)" }}>
          Nothing saved yet. Use the bookmark button on any movie to keep it here.
        </p>
      )}
      <AnimatePresence initial={false}>
        {bookmarked.map((movie) => (
          <m.div
            key={movie.id}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: "hidden" }}
          >
            <div className="list-row">
              <button type="button" onClick={() => goToMovie(movie)}>
                <span className="list-thumb">
                  <Poster movie={movie} sizes="2.4rem" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="truncate-line" style={{ display: "block" }}>
                    {movie.title}
                  </span>
                  <span
                    className="truncate-line"
                    style={{
                      display: "block",
                      marginTop: "0.2rem",
                      color: "var(--ink-3)",
                      fontSize: "0.75rem",
                      textTransform: "capitalize",
                    }}
                  >
                    {topGenres(movie, 2).join(", ")}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="ghost-btn"
                aria-label={`Remove ${movie.title} from bookmarks`}
                onClick={() => toggleBookmark(movie.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </m.div>
        ))}
      </AnimatePresence>
    </Panel>
  );
}
