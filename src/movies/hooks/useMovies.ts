import { useEffect, useState } from "react";
import type { Movie } from "../types";

const CACHE_KEY = "movies_api_cache";
const FRESH_FOR_MS = 3 * 60 * 1000;

const API_URL = import.meta.env.PROD
  ? "https://zip-courtroom-dragonwarrior.vercel.app/api/movies"
  : "/api/movies";

interface CachedMovies {
  movies: Movie[];
  timestamp: number;
}

function readCache(): CachedMovies | null {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    return Array.isArray(cached?.movies) && cached.movies.length > 0 ? cached : null;
  } catch {
    return null;
  }
}

async function fetchMovies(): Promise<Movie[]> {
  const response = await fetch(API_URL);
  if (!response.ok) throw new Error(`Movies responded with ${response.status}`);
  const { movies } = (await response.json()) as { movies: Movie[] };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ movies, timestamp: Date.now() }));
  } catch {
    // No room to cache; the next visit simply downloads the list again.
  }
  return movies;
}

// Runs as soon as the bundle does, so the request races the rest of the app instead of waiting
// for the first render.
const cached = readCache();
const isFresh = cached !== null && Date.now() - cached.timestamp < FRESH_FOR_MS;
let request: Promise<Movie[]> | null = isFresh ? null : fetchMovies();
request?.catch(() => {});

/**
 * Returning visitors see their last copy immediately, however old, while a newer one loads in the
 * background. The API can take several seconds to wake up, and the list rarely changes.
 */
export function useMovies() {
  const [movies, setMovies] = useState<Movie[] | null>(cached?.movies ?? null);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    let active = true;
    request
      ?.then((next) => {
        if (!active) return;
        setMovies((current) =>
          current && JSON.stringify(current) === JSON.stringify(next) ? current : next
        );
      })
      .catch(() => active && setIsError(true));
    return () => {
      active = false;
    };
  }, []);

  const retry = () => {
    setIsError(false);
    request = fetchMovies();
    request.then(setMovies, () => setIsError(true));
  };

  return { movies, isLoading: !movies && !isError, isError: !movies && isError, retry };
}
