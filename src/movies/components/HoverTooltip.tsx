import { useEffect, useMemo, useRef } from "react";
import { Star } from "lucide-react";
import { flight, onSteer } from "../flight";
import { useMovieStore } from "../store";
import type { SpatialMovie } from "../types";
import { topGenres } from "../utils/filterUtils";

export function HoverTooltip({ movies }: { movies: SpatialMovie[] }) {
  const hoveredMovieId = useMovieStore((s) => (s.selectedMovieId ? null : s.hoveredMovieId));
  const movie = useMemo(
    () => movies.find((candidate) => candidate.id === hoveredMovieId),
    [movies, hoveredMovieId]
  );
  return movie ? <Tooltip movie={movie} /> : null;
}

function Tooltip({ movie }: { movie: SpatialMovie }) {
  const ref = useRef<HTMLDivElement>(null);

  // Follows the pointer by writing the transform directly; React only renders when the movie changes.
  useEffect(() => {
    const element = ref.current!;
    const place = () => {
      const { x, y } = flight.pointer;
      const flip = x + 36 + element.offsetWidth > window.innerWidth;
      const left = flip ? x - 30 - element.offsetWidth : x + 30;
      element.style.transform = `translate3d(${left}px, ${y - 20}px, 0)`;
    };
    place();
    return onSteer(place);
  }, [movie]);

  return (
    <div ref={ref} style={{ position: "fixed", top: 0, left: 0, zIndex: 55, pointerEvents: "none" }}>
      <div key={movie.id} className="tooltip">
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <span className="truncate-line">{movie.title}</span>
          {movie.favorite && (
            <Star size={11} fill="var(--gold)" color="var(--gold)" style={{ flexShrink: 0 }} />
          )}
        </div>
        <div
          className="truncate-line"
          style={{ marginTop: "0.15rem", color: "var(--ink-3)", textTransform: "capitalize" }}
        >
          {topGenres(movie, 3).join(", ")}
        </div>
      </div>
    </div>
  );
}
