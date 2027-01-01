import { useEffect, type ReactNode } from "react";
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { RootLayout } from "./movies/components/RootLayout";
import { useMoviesContext } from "./movies/context";
import { useMovieStore, type ViewMode } from "./movies/store";

// Each view is its own chunk: the grid never has to download three.js, for example.
const Home3DView = lazyRouteComponent(
  () => import("./movies/components/Home3DView"),
  "Home3DView"
);
const MovieGridView = lazyRouteComponent(
  () => import("./movies/components/MovieGridView"),
  "MovieGridView"
);
const MovieShelfView = lazyRouteComponent(
  () => import("./movies/components/MovieShelfView"),
  "MovieShelfView"
);

function View({ mode, children }: { mode: ViewMode; children: ReactNode }) {
  const setViewMode = useMovieStore((s) => s.setViewMode);
  useEffect(() => setViewMode(mode), [mode, setViewMode]);
  return children;
}

function HomeRoute() {
  return (
    <View mode="3d">
      <Home3DView />
    </View>
  );
}

function GridRoute() {
  const { filteredMovies } = useMoviesContext();
  return (
    <View mode="grid">
      <MovieGridView movies={filteredMovies} />
    </View>
  );
}

function ShelfRoute() {
  const { filteredMovies } = useMoviesContext();
  return (
    <View mode="shelf">
      <MovieShelfView movies={filteredMovies} />
    </View>
  );
}

// The router preloads whatever `preload` the route component exposes, alongside the movie list.
HomeRoute.preload = Home3DView.preload;
GridRoute.preload = MovieGridView.preload;
ShelfRoute.preload = MovieShelfView.preload;

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomeRoute,
});

const gridRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/grid",
  component: GridRoute,
});

const shelfRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/shelf",
  component: ShelfRoute,
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, gridRoute, shelfRoute]),
  basepath: import.meta.env.BASE_URL,
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
