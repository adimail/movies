import { useMovieStore } from "../store";
import { getActiveFiltersText } from "../utils/filterUtils";

export function NoResultsFallback() {
  const settings = useMovieStore((s) => s.settings);
  const clearFilters = useMovieStore((s) => s.clearFilters);

  return (
    <div
      className="view-enter"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.75rem",
        minHeight: "70dvh",
        padding: "2rem",
        textAlign: "center",
      }}
    >
      <div style={{ fontFamily: "var(--serif)", fontSize: "1.75rem" }}>Empty void</div>
      <p style={{ maxWidth: "24rem", margin: 0, color: "var(--ink-3)", fontSize: "0.875rem", lineHeight: 1.6 }}>
        No movie matches {getActiveFiltersText(settings).join(" + ").toLowerCase() || "the filters"}.
      </p>
      <button
        type="button"
        className="wide-btn"
        style={{ width: "auto", marginTop: "0.75rem", padding: "0.7rem 1.5rem" }}
        onClick={clearFilters}
      >
        Clear filters
      </button>
    </div>
  );
}
