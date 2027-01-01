import { flight } from "../flight";
import { matchesGenres } from "../math";
import { useMovieStore, type Settings } from "../store";
import { SCORE_KEYS, type Movie } from "../types";

/** "visualSpectacle" -> "visual Spectacle"; CSS handles the capitals. */
export const genreLabel = (key: string) =>
  key === "scifi" ? "Sci-Fi" : key.replace(/([A-Z])/g, " $1").trim();

export function topGenres(movie: Movie, count: number): string[] {
  return SCORE_KEYS.map((key, i) => ({ key, score: movie.scores[i] }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ key }) => genreLabel(key));
}

export function passesFilters(
  movie: Movie,
  { favoritesOnly, selectedGenres }: Pick<Settings, "favoritesOnly" | "selectedGenres">
): boolean {
  if (favoritesOnly && !movie.favorite) return false;
  return selectedGenres.length === 0 || matchesGenres(movie, selectedGenres);
}

export function getActiveFiltersText(settings: Settings) {
  const activeFilters: string[] = [];
  if (settings.favoritesOnly) activeFilters.push("Favorites Only");
  activeFilters.push(...settings.selectedGenres.map((g) => genreLabel(g).toUpperCase()));
  return activeFilters;
}

/**
 * Takes the active view to a movie, clearing the filters first if they would hide it.
 * Every entry point (search, bookmarks, shortcuts, shared links) goes through here.
 */
export function goToMovie(movie: Movie, openDetails = true) {
  const state = useMovieStore.getState();
  if (!passesFilters(movie, state.settings)) state.clearFilters();
  state.closeMenus();
  state.setPanelExpanded(false);
  flight.jumpInstanceId = null;
  state.setJumpTargetMovieId(movie.id, openDetails);
}

export function goToRandomMovie(movies: Movie[]) {
  if (movies.length === 0) return;
  const { jumpTargetMovieId, viewMode } = useMovieStore.getState();
  let pick = movies[Math.floor(Math.random() * movies.length)];
  if (pick.id === jumpTargetMovieId && movies.length > 1) {
    pick = movies[(movies.indexOf(pick) + 1) % movies.length];
  }
  goToMovie(pick, viewMode === "grid");
}
