import { useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { AnimatePresence } from "framer-motion";
import { NoToneMapping } from "three";
import { useShallow } from "zustand/shallow";
import { clamp, flight, holdPosition } from "../flight";
import { isSceneBlocked, useMovieStore } from "../store";
import { useMoviesContext } from "../context";
import { goToRandomMovie } from "../utils/filterUtils";
import { prefetchPosters } from "../utils/textureUtils";
import { pushForward } from "../hooks/useSceneInteractions";
import { WHEEL_DISTANCE } from "../constants";
import { CustomCursor } from "./CustomCursor";
import { GenreCompass } from "./GenreCompass";
import { HoverTooltip } from "./HoverTooltip";
import { MobileControls } from "./MobileControls";
import { MoviesScene } from "./MoviesScene";
import { OnboardingOverlay } from "./OnboardingOverlay";
import { TastePanel } from "./TastePanel";

/** The detail view has fully covered the scene by then. */
const PAUSE_AFTER_MS = 900;
/** Firefox reports wheel deltas in lines; roughly one line of text in pixels. */
const LINE_HEIGHT = 18;

export function Home3DView() {
  const { spatialMovies, filteredMovies } = useMoviesContext();
  const { selectedMovieId, isPanelExpanded, isMenuOpen, isMobile, hasSeenTutorial } = useMovieStore(
    useShallow((s) => ({
      selectedMovieId: s.selectedMovieId,
      isPanelExpanded: s.isPanelExpanded,
      isMenuOpen: s.isSettingsOpen || s.isHelpOpen || s.isBookmarkDrawerOpen,
      isMobile: s.isMobile,
      hasSeenTutorial: s.hasSeenTutorial,
    }))
  );

  // Nothing behind an open movie is visible, so stop spending GPU time on it.
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    if (!selectedMovieId) {
      setIsPaused(false);
      return;
    }
    const timer = setTimeout(() => setIsPaused(true), PAUSE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [selectedMovieId]);

  useEffect(() => {
    const timer = setTimeout(() => prefetchPosters(spatialMovies.map((m) => m.posterUrl)), 2500);
    return () => clearTimeout(timer);
  }, [spatialMovies]);

  useFlightKeys();

  const onWheel = (e: React.WheelEvent) => {
    if (isSceneBlocked()) return;
    const state = useMovieStore.getState();
    if (state.jumpTargetMovieId) {
      state.setJumpTargetMovieId(null);
      holdPosition();
    }
    if (!state.hasSeenTutorial) state.setHasSeenTutorial(true);
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * LINE_HEIGHT : e.deltaY;
    pushForward(clamp(pixels, -400, 400) * WHEEL_DISTANCE);
  };

  const showCustomCursor = !isMobile && !selectedMovieId && !isPanelExpanded && !isMenuOpen;

  return (
    <div
      onWheel={onWheel}
      className="view-enter"
      style={{ position: "absolute", inset: 0, touchAction: "none" }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          cursor: showCustomCursor ? "none" : "default",
          opacity: isPanelExpanded ? 0.12 : 1,
          transition: "opacity 0.6s ease",
        }}
      >
        <Canvas
          frameloop={isPaused ? "never" : "always"}
          camera={{ position: [0, 0, 41], fov: 60, near: 0.5, far: 220 }}
          gl={{
            // Card edges are smoothed in their shader, so multisampling would only cost fill rate.
            antialias: false,
            alpha: false,
            stencil: false,
            powerPreference: "high-performance",
            toneMapping: NoToneMapping,
          }}
        >
          <MoviesScene movies={filteredMovies} />
        </Canvas>
      </div>
      <div className="vignette" />

      {showCustomCursor && <CustomCursor />}
      {!isMobile && <GenreCompass />}
      {!isMobile && <HoverTooltip movies={filteredMovies} />}
      {!isMobile && filteredMovies.length > 0 && <TastePanel movies={filteredMovies} />}
      {isMobile && <MobileControls onRandomJump={() => goToRandomMovie(filteredMovies)} />}
      <AnimatePresence>
        {!hasSeenTutorial && <OnboardingOverlay key="onboarding" isMobile={isMobile} />}
      </AnimatePresence>
    </div>
  );
}

/** Arrow keys as a throttle and side thrusters, for flying without a wheel. */
function useFlightKeys() {
  useEffect(() => {
    const held = new Set<string>();

    const apply = () => {
      const blocked = isSceneBlocked();
      const axis = (positive: string, negative: string) =>
        blocked ? 0 : Number(held.has(positive)) - Number(held.has(negative));
      flight.throttle = axis("ArrowUp", "ArrowDown");
      flight.strafe.x = axis("ArrowRight", "ArrowLeft");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.key.startsWith("Arrow") || isSceneBlocked()) return;
      if (document.activeElement?.matches("input, textarea")) return;
      e.preventDefault();
      const state = useMovieStore.getState();
      if (state.jumpTargetMovieId) {
        state.setJumpTargetMovieId(null);
        holdPosition();
      }
      if (!state.hasSeenTutorial) state.setHasSeenTutorial(true);
      held.add(e.key);
      apply();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (held.delete(e.key)) apply();
    };
    const releaseAll = () => {
      held.clear();
      apply();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAll);
      flight.throttle = flight.strafe.x = 0;
    };
  }, []);
}
