import { useEffect, useMemo, useRef } from "react";
import { Outlet, useLocation, useRouter } from "@tanstack/react-router";
import { AnimatePresence, domAnimation, LazyMotion } from "framer-motion";
import { useShallow } from "zustand/shallow";
import { useMovies } from "../hooks/useMovies";
import { isMobileViewport, useMovieStore } from "../store";
import { generateSpatialData, genreScore } from "../math";
import { holdPosition, setPointer } from "../flight";
import { MoviesContext } from "../context";
import { setAmbience } from "../utils/ambience";
import { closeDetailsOnBack } from "../utils/backButton";
import { goToMovie, goToRandomMovie, passesFilters } from "../utils/filterUtils";
import type { SpatialMovie } from "../types";
import { BookmarkDrawer } from "./BookmarkDrawer";
import { HelpMenu } from "./HelpMenu";
import { MovieDetail } from "./MovieDetail";
import { SearchBar } from "./SearchBar";
import { SettingsMenu } from "./SettingsMenu";
import { TopBar, VIEWS } from "./TopBar";

const EMPTY: SpatialMovie[] = [];

export function RootLayout() {
  const { movies, isLoading, isError, retry } = useMovies();
  const spatialMovies = useMemo(() => (movies ? generateSpatialData(movies) : EMPTY), [movies]);

  const {
    selectedMovieId,
    isSettingsOpen,
    isHelpOpen,
    isBookmarkDrawerOpen,
    isMobile,
    muted,
    favoritesOnly,
    selectedGenres,
  } = useMovieStore(
    useShallow((s) => ({
      selectedMovieId: s.selectedMovieId,
      isSettingsOpen: s.isSettingsOpen,
      isHelpOpen: s.isHelpOpen,
      isBookmarkDrawerOpen: s.isBookmarkDrawerOpen,
      isMobile: s.isMobile,
      muted: s.settings.muted,
      favoritesOnly: s.settings.favoritesOnly,
      selectedGenres: s.settings.selectedGenres,
    }))
  );

  // Depends on the filters alone: dragging an unrelated slider must not rebuild the views.
  const filteredMovies = useMemo(() => {
    const filtered = spatialMovies.filter((movie) =>
      passesFilters(movie, { favoritesOnly, selectedGenres })
    );
    if (selectedGenres.length > 0) {
      filtered.sort((a, b) => genreScore(b, selectedGenres) - genreScore(a, selectedGenres));
    }
    return filtered;
  }, [spatialMovies, favoritesOnly, selectedGenres]);

  const context = useMemo(
    () => ({ spatialMovies, filteredMovies }),
    [spatialMovies, filteredMovies]
  );

  const selectedMovie = useMemo(
    () => spatialMovies.find((movie) => movie.id === selectedMovieId),
    [spatialMovies, selectedMovieId]
  );

  useSharedLink(spatialMovies);
  useGlobalInput(filteredMovies);
  usePreloadViews();

  useEffect(() => setAmbience(!muted), [muted]);
  useEffect(closeDetailsOnBack, []);

  if (isLoading) {
    return (
      <div className="loader" role="status" aria-label="Loading movies">
        <div className="loader-cards">
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="loader">
        <div style={{ width: "min(20rem, 90vw)", textAlign: "center", fontSize: "0.875rem" }}>
          <p style={{ marginBottom: "1.25rem", color: "var(--ink-2)" }}>
            The movie list could not be loaded. Check your connection and try again.
          </p>
          <button type="button" className="wide-btn" onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <LazyMotion features={domAnimation} strict>
      <MoviesContext.Provider value={context}>
        {/* Everything behind an open movie is inert, which also keeps keyboard focus inside it. */}
        <div style={{ position: "relative", height: "100%", overflow: "hidden" }} inert={!!selectedMovie}>
          <Outlet />
          <TopBar />
          <SearchBar movies={spatialMovies} />
          <AnimatePresence>
            {isSettingsOpen && <SettingsMenu key="settings" matchCount={filteredMovies.length} />}
            {isHelpOpen && !isMobile && <HelpMenu key="help" />}
            {isBookmarkDrawerOpen && <BookmarkDrawer key="bookmarks" movies={spatialMovies} />}
          </AnimatePresence>
        </div>
        <AnimatePresence>
          {selectedMovie && (
            <MovieDetail
              key="detail"
              movie={selectedMovie}
              allMovies={spatialMovies}
              siblings={filteredMovies}
            />
          )}
        </AnimatePresence>
      </MoviesContext.Provider>
    </LazyMotion>
  );
}

/** Opens the movie from a shared `?movie=` link once, then tidies the address bar. */
function useSharedLink(movies: SpatialMovie[]) {
  const handled = useRef(false);

  useEffect(() => {
    if (movies.length === 0 || handled.current) return;
    handled.current = true;
    const url = new URL(window.location.href);
    const title = url.searchParams.get("movie")?.toLowerCase();
    if (!title) return;

    const id = url.searchParams.get("id");
    const matches = movies.filter((movie) => movie.title.toLowerCase() === title);
    const target = matches.find((movie) => movie.id === id) ?? matches[0];
    if (target) goToMovie(target);

    url.searchParams.delete("movie");
    url.searchParams.delete("id");
    window.history.replaceState(window.history.state, "", url);
  }, [movies]);
}

/** Fetches the code of the other views while idle, so switching to them is instant. */
function usePreloadViews() {
  const router = useRouter();

  useEffect(() => {
    const preload = () => VIEWS.forEach(({ to }) => router.preloadRoute({ to }).catch(() => {}));
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(preload, 2500);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => requestIdleCallback(preload), 1500);
    return () => clearTimeout(timer);
  }, [router]);
}

function useGlobalInput(filteredMovies: SpatialMovie[]) {
  const router = useRouter();
  const { pathname } = useLocation();
  const moviesRef = useRef(filteredMovies);
  moviesRef.current = filteredMovies;

  useEffect(() => {
    const state = useMovieStore.getState;

    const onResize = () => {
      const mobile = isMobileViewport();
      if (state().isMobile !== mobile) state().setIsMobile(mobile);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "touch") setPointer(e.clientX, e.clientY);
    };

    // A clicked button keeps focus, which would make Space press it again instead of jumping.
    const onClick = (e: MouseEvent) => {
      const focused = document.activeElement;
      if (e.detail > 0 && focused instanceof HTMLButtonElement) focused.blur();
      if (e.detail > 0 && focused instanceof HTMLAnchorElement) focused.blur();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const s = state();
      const focused = document.activeElement;
      const isTyping = focused?.matches("input:not([type=range]), textarea") ?? false;
      if (isTyping) return;

      if (e.key === "Escape") {
        // One layer at a time, topmost first.
        if (s.selectedMovieId) s.setSelectedMovieId(null);
        else if (s.isSettingsOpen || s.isHelpOpen || s.isBookmarkDrawerOpen) s.closeMenus();
        else if (s.isPanelExpanded) s.setPanelExpanded(false);
        else if (s.jumpTargetMovieId) {
          s.setJumpTargetMovieId(null);
          holdPosition();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey || s.selectedMovieId) return;

      if (e.key === " ") {
        if (focused?.matches("button, a, input, [role=dialog]")) return;
        e.preventDefault();
        goToRandomMovie(moviesRef.current);
      } else if (e.key === "s" || e.key === "S" || e.key === ",") {
        s.setSettingsOpen(!s.isSettingsOpen);
      } else if (e.key === "?" && !s.isMobile) {
        s.setHelpOpen(!s.isHelpOpen);
      } else if (e.key === "1" || e.key === "2" || e.key === "3") {
        router.navigate({ to: VIEWS[Number(e.key) - 1].to });
      }
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [router]);

  // A jump belongs to the view it was started in, unless it is still waiting for that view.
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    useMovieStore.getState().closeMenus();
    useMovieStore.getState().setJumpTargetMovieId(null);
  }, [pathname]);
}
