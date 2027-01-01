import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Search, Star, X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { useMovieStore } from "../store";
import type { SpatialMovie } from "../types";
import { goToMovie, passesFilters } from "../utils/filterUtils";
import { Poster } from "./Poster";

const MAX_RESULTS = 8;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

interface SearchEntry {
  movie: SpatialMovie;
  title: string;
  description: string;
}

/** Title matches come first, best of all at the start of the title or of a word in it. */
function rank(entry: SearchEntry, query: string): number {
  const at = entry.title.indexOf(query);
  if (at === 0) return 0;
  if (at > 0) return entry.title[at - 1] === " " ? 1 : 2;
  return entry.description.includes(query) ? 3 : -1;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const parts: { text: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), hit: false });
    parts.push({ text: text.slice(at, at + query.length), hit: true });
    from = at + query.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), hit: false });
  return parts.map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text));
}

function snippet(text: string, query: string, context = 38): string | null {
  const at = text.toLowerCase().indexOf(query);
  if (at === -1) return null;
  const start = Math.max(0, at - context);
  const end = Math.min(text.length, at + query.length + context);
  const body = text.slice(start, end).replace(/\s+/g, " ");
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export function SearchBar({ movies }: { movies: SpatialMovie[] }) {
  const [input, setInput] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [selected, setSelected] = useState(0);
  const { isMobile, favoritesOnly, selectedGenres } = useMovieStore(
    useShallow((s) => ({
      isMobile: s.isMobile,
      favoritesOnly: s.settings.favoritesOnly,
      selectedGenres: s.settings.selectedGenres,
    }))
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Typing always stays responsive; the result list catches up when there is time.
  const query = useDeferredValue(input).trim().toLowerCase();
  const index = useMemo<SearchEntry[]>(
    () =>
      movies.map((movie) => ({
        movie,
        title: movie.title.toLowerCase(),
        description: movie.description.toLowerCase(),
      })),
    [movies]
  );
  const results = useMemo(() => {
    if (!query) return [];
    return index
      .map((entry) => ({ movie: entry.movie, rank: rank(entry, query) }))
      .filter((result) => result.rank >= 0)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MAX_RESULTS)
      .map((result) => result.movie);
  }, [index, query]);

  const showResults = isOpen && query.length > 0;

  useEffect(() => setSelected(0), [query]);

  useEffect(() => {
    listRef.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const close = () => {
    setIsOpen(false);
    setIsExpanded(false);
    inputRef.current?.blur();
  };

  const choose = (movie: SpatialMovie) => {
    setInput("");
    close();
    goToMovie(movie);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (input) setInput("");
      else close();
    } else if (!showResults) {
      return;
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setSelected((current) => (current + step + results.length) % (results.length || 1));
    } else if (e.key === "Enter" && results[selected]) {
      e.preventDefault();
      choose(results[selected]);
    }
  };

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      const isSearchKey = e.key === "k" && (e.metaKey || e.ctrlKey);
      const state = useMovieStore.getState();
      if (!isSearchKey || state.selectedMovieId) return;
      e.preventDefault();
      state.closeMenus();
      setIsExpanded(true);
      requestAnimationFrame(() => inputRef.current?.select());
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return;
      setIsOpen(false);
      setIsExpanded(false);
    };
    document.addEventListener("keydown", onShortcut);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onShortcut);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  if (isMobile && !isExpanded) {
    return (
      <button
        type="button"
        className="icon-btn"
        aria-label="Search"
        style={{ position: "fixed", top: "var(--top)", left: "3.65rem", zIndex: 60 }}
        onClick={() => {
          setIsExpanded(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        <Search size={18} />
      </button>
    );
  }

  return (
    <div ref={containerRef} className="search" data-mobile={isMobile || undefined}>
      <div className="search-field">
        {isMobile ? (
          <button
            type="button"
            className="ghost-btn"
            style={{ marginLeft: "-0.6rem" }}
            aria-label="Close search"
            onClick={close}
          >
            <ArrowLeft size={17} />
          </button>
        ) : (
          <Search size={15} color="var(--ink-3)" />
        )}
        <input
          ref={inputRef}
          value={input}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setInput(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={`Search ${movies.length} movies`}
          aria-label="Search movies"
          role="combobox"
          aria-expanded={showResults}
          aria-controls="search-results"
          aria-activedescendant={showResults && results[selected] ? `result-${selected}` : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
        />
        {input ? (
          <button
            type="button"
            className="ghost-btn"
            style={{ marginRight: "-0.6rem" }}
            aria-label="Clear search"
            onClick={() => {
              setInput("");
              inputRef.current?.focus();
            }}
          >
            <X size={15} />
          </button>
        ) : (
          !isMobile && <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
        )}
      </div>

      {showResults && (
        <div
          ref={listRef}
          id="search-results"
          role="listbox"
          aria-label="Movies"
          className="search-results scroll-thin"
        >
          {results.length === 0 && (
            <div style={{ padding: "1rem", color: "var(--ink-3)", fontSize: "0.8125rem" }}>
              No movie matches “{input.trim()}”.
            </div>
          )}
          {results.map((movie, i) => {
            const text = snippet(movie.description, query);
            const hidden = !passesFilters(movie, { favoritesOnly, selectedGenres });
            return (
              <button
                key={movie.id}
                id={`result-${i}`}
                type="button"
                role="option"
                aria-selected={i === selected}
                tabIndex={-1}
                className="search-result"
                onClick={() => choose(movie)}
                onPointerMove={() => setSelected(i)}
              >
                <span className="list-thumb">
                  <Poster movie={movie} sizes="2.4rem" />
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: "0.8125rem" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                    <span className="truncate-line">
                      <Highlight text={movie.title} query={query} />
                    </span>
                    {movie.favorite && (
                      <Star size={11} fill="var(--gold)" color="var(--gold)" style={{ flexShrink: 0 }} />
                    )}
                  </span>
                  <span
                    style={{
                      display: "block",
                      marginTop: "0.25rem",
                      color: "var(--ink-3)",
                      fontSize: "0.75rem",
                      lineHeight: 1.4,
                    }}
                  >
                    {hidden ? (
                      <span style={{ color: "var(--gold)" }}>Hidden by filters. Opens and clears them.</span>
                    ) : (
                      text && <Highlight text={text} query={query} />
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
