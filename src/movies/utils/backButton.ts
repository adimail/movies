import { useMovieStore } from "../store";

/**
 * Makes Back, and the swipe-back gesture on phones, close an open movie instead of leaving the
 * page. Opening one adds a history entry, and closing it any other way takes that entry away.
 */
export function closeDetailsOnBack() {
  let hasEntry = false;

  const unsubscribe = useMovieStore.subscribe((state, previous) => {
    if (state.selectedMovieId === previous.selectedMovieId) return;
    if (state.selectedMovieId && !hasEntry) {
      hasEntry = true;
      // The address stays the same, so this bypasses the router's wrapper around `pushState`.
      History.prototype.pushState.call(window.history, window.history.state, "");
    } else if (!state.selectedMovieId && hasEntry) {
      hasEntry = false;
      window.history.back();
    }
  });

  const onPopState = () => {
    if (!hasEntry) return;
    hasEntry = false;
    useMovieStore.getState().setSelectedMovieId(null);
  };
  window.addEventListener("popstate", onPopState);

  return () => {
    unsubscribe();
    window.removeEventListener("popstate", onPopState);
  };
}
