import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { clamp, flight } from "../flight";
import { useMovieStore } from "../store";
import { SCORE_KEYS, type MovieScores, type SpatialMovie } from "../types";
import { getTasteVectorFromCursor } from "../math";
import { genreLabel } from "../utils/filterUtils";

const SAMPLE_MS = 125;

/** Samples the steering a few times a second and only re-renders when the answer changed. */
function useTasteVector(movies: SpatialMovie[]): MovieScores {
  const [vector, setVector] = useState<MovieScores>(() => SCORE_KEYS.map(() => 0));

  useEffect(() => {
    const sample = () => {
      if (document.hidden || useMovieStore.getState().selectedMovieId) return;
      const source = flight.visibleMovies.length > 0 ? flight.visibleMovies : movies;
      const next = getTasteVectorFromCursor(flight.steer, source, 7);
      setVector((current) => (current.every((value, i) => value === next[i]) ? current : next));
    };
    sample();
    const timer = setInterval(sample, SAMPLE_MS);
    return () => clearInterval(timer);
  }, [movies]);

  return vector;
}

export function TastePanel({ movies }: { movies: SpatialMovie[] }) {
  const { isPanelExpanded, setPanelExpanded, hoveredMovieId } = useMovieStore(
    useShallow((s) => ({
      isPanelExpanded: s.isPanelExpanded,
      setPanelExpanded: s.setPanelExpanded,
      hoveredMovieId: s.hoveredMovieId,
    }))
  );
  const vector = useTasteVector(movies);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isPanelExpanded) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) setPanelExpanded(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isPanelExpanded, setPanelExpanded]);

  const hovered = useMemo(
    () => (isPanelExpanded ? undefined : movies.find((movie) => movie.id === hoveredMovieId)),
    [movies, hoveredMovieId, isPanelExpanded]
  );
  const scores = hovered?.scores ?? vector;
  const ranked = useMemo(
    () =>
      SCORE_KEYS.map((key, i) => ({ key, value: scores[i] }))
        .sort((a, b) => b.value - a.value)
        .slice(0, isPanelExpanded ? SCORE_KEYS.length : 3),
    [scores, isPanelExpanded]
  );

  const share = (towards: number[], away: number[]) => {
    const sum = (keys: number[]) => keys.reduce((total, i) => total + scores[i], 0);
    const a = sum(towards);
    return clamp((a / (a + sum(away) || 1)) * 100, 4, 96);
  };

  return (
    <div
      ref={panelRef}
      className="taste"
      data-tone={hovered ? (hovered.favorite ? "favorite" : "regular") : undefined}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: "1.25rem",
          marginBottom: "0.85rem",
          color: "var(--ink)",
          fontSize: "0.8125rem",
        }}
      >
        <span className="truncate-line">{hovered ? hovered.title : "Where you are heading"}</span>
        {isPanelExpanded && (
          <button
            type="button"
            className="ghost-btn"
            style={{ margin: "-0.5rem" }}
            aria-label="Collapse"
            onClick={() => setPanelExpanded(false)}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div style={{ display: "grid", gap: "0.75rem", marginBottom: "1.1rem" }}>
        <Spectrum left="Reality" right="Fantasy" position={share([1, 6, 11], [4, 9, 10])} />
        <Spectrum left="Dark" right="Light" position={share([0, 3, 8], [2, 5, 7])} />
      </div>

      <div style={{ display: "grid", gap: "0.5rem" }}>
        {ranked.map(({ key, value }) => (
          <div key={key} style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <span style={{ width: "6.5rem", flexShrink: 0, textTransform: "capitalize" }}>
              {genreLabel(key)}
            </span>
            <div className="taste-bar">
              <div style={{ transform: `scaleX(${value / 10})` }} />
            </div>
            <span style={{ width: "1rem", textAlign: "right", color: "var(--ink)" }}>{value}</span>
          </div>
        ))}
      </div>

      {!isPanelExpanded && (
        <button
          type="button"
          className="wide-btn"
          style={{ marginTop: "1rem", padding: "0.45rem", fontSize: "0.75rem" }}
          onClick={() => setPanelExpanded(true)}
        >
          Full breakdown
        </button>
      )}
    </div>
  );
}

function Spectrum({ left, right, position }: { left: string; right: string; position: number }) {
  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: "0.4rem",
          color: "var(--ink-3)",
        }}
      >
        <span>{left}</span>
        <span>{right}</span>
      </div>
      <div style={{ position: "relative", height: 3, borderRadius: 3, background: "rgba(255,255,255,0.12)" }}>
        {/* A full-width carrier, so the marker moves with a transform instead of a layout change. */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `translateX(${position}%)`,
            transition: "transform 0.45s var(--ease-out)",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: -4,
              left: -3,
              width: 6,
              height: 11,
              borderRadius: 2,
              background: "var(--gold)",
            }}
          />
        </div>
      </div>
    </div>
  );
}
