import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";

export interface Settings {
  selectedGenres: string[];
  favoritesOnly: boolean;
  density: number;
  cardScale: number;
  flightSpeed: number;
  reduceMotion: boolean;
  invertScroll: boolean;
  muted: boolean;
}

export type ViewMode = "3d" | "grid" | "shelf";

/**
 * UI state only. Anything that changes every frame (camera, cursor, visible cards) lives in
 * `flight.ts`, because each `set` here notifies every subscriber.
 */
interface MovieStore {
  viewMode: ViewMode;
  selectedMovieId: string | null;
  hoveredMovieId: string | null;
  isPanelExpanded: boolean;
  isSettingsOpen: boolean;
  isHelpOpen: boolean;
  isBookmarkDrawerOpen: boolean;
  isMobile: boolean;
  hasSeenTutorial: boolean;
  hasSeenGridTutorial: boolean;
  settings: Settings;
  /** The movie the active view should travel to. Each view clears it once it arrives. */
  jumpTargetMovieId: string | null;
  openDetailsOnJump: boolean;
  bookmarkedMovieIds: string[];

  setViewMode: (mode: ViewMode) => void;
  setSelectedMovieId: (id: string | null) => void;
  setHoveredMovieId: (id: string | null) => void;
  setPanelExpanded: (expanded: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  setBookmarkDrawerOpen: (open: boolean) => void;
  closeMenus: () => void;
  setIsMobile: (mobile: boolean) => void;
  setHasSeenTutorial: (seen: boolean) => void;
  setHasSeenGridTutorial: (seen: boolean) => void;
  setJumpTargetMovieId: (id: string | null, openDetails?: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  toggleGenre: (genre: string) => void;
  clearFilters: () => void;
  toggleBookmark: (id: string) => void;
}

export const isMobileViewport = () => window.innerWidth < 768;

export const defaultSettings: Settings = {
  selectedGenres: [],
  favoritesOnly: false,
  density: 1.5,
  cardScale: 1,
  flightSpeed: 1,
  reduceMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  invertScroll: false,
  muted: true,
};

type PersistedState = Pick<
  MovieStore,
  "viewMode" | "settings" | "hasSeenTutorial" | "hasSeenGridTutorial" | "bookmarkedMovieIds"
>;

let lastWritten: PersistedState | null = null;

/**
 * zustand's default storage serialises and writes on every `set`, including hovers. This one only
 * touches localStorage when a persisted field really changed.
 */
const preferenceStorage: PersistStorage<PersistedState> = {
  getItem: (name) => {
    try {
      return JSON.parse(localStorage.getItem(name) ?? "null");
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    const next = value.state;
    const previous = lastWritten;
    if (
      previous &&
      (Object.keys(next) as (keyof PersistedState)[]).every((key) => previous[key] === next[key])
    ) {
      return;
    }
    lastWritten = next;
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // Private browsing or a full quota: preferences simply do not survive a reload.
    }
  },
  removeItem: (name) => localStorage.removeItem(name),
};

export const useMovieStore = create<MovieStore>()(
  persist(
    (set) => ({
      viewMode: "3d",
      selectedMovieId: null,
      hoveredMovieId: null,
      isPanelExpanded: false,
      isSettingsOpen: false,
      isHelpOpen: false,
      isBookmarkDrawerOpen: false,
      isMobile: isMobileViewport(),
      hasSeenTutorial: false,
      hasSeenGridTutorial: false,
      settings: defaultSettings,
      jumpTargetMovieId: null,
      openDetailsOnJump: true,
      bookmarkedMovieIds: [],

      setViewMode: (mode) => set({ viewMode: mode, hoveredMovieId: null, isPanelExpanded: false }),
      setSelectedMovieId: (id) => set({ selectedMovieId: id }),
      setHoveredMovieId: (id) => set({ hoveredMovieId: id }),
      setPanelExpanded: (expanded) => set({ isPanelExpanded: expanded }),
      // Only one menu is ever open, so opening one closes the others.
      setSettingsOpen: (open) =>
        set({ isSettingsOpen: open, ...(open && { isHelpOpen: false, isBookmarkDrawerOpen: false }) }),
      setHelpOpen: (open) =>
        set({ isHelpOpen: open, ...(open && { isSettingsOpen: false, isBookmarkDrawerOpen: false }) }),
      setBookmarkDrawerOpen: (open) =>
        set({ isBookmarkDrawerOpen: open, ...(open && { isSettingsOpen: false, isHelpOpen: false }) }),
      closeMenus: () =>
        set({ isSettingsOpen: false, isHelpOpen: false, isBookmarkDrawerOpen: false }),
      setIsMobile: (mobile) => set({ isMobile: mobile }),
      setHasSeenTutorial: (seen) => set({ hasSeenTutorial: seen }),
      setHasSeenGridTutorial: (seen) => set({ hasSeenGridTutorial: seen }),
      setJumpTargetMovieId: (id, openDetails = true) =>
        set({ jumpTargetMovieId: id, openDetailsOnJump: openDetails }),
      updateSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),
      toggleGenre: (genre) =>
        set(({ settings }) => ({
          settings: {
            ...settings,
            selectedGenres: settings.selectedGenres.includes(genre)
              ? settings.selectedGenres.filter((selected) => selected !== genre)
              : [...settings.selectedGenres, genre],
          },
        })),
      clearFilters: () =>
        set((state) => ({
          settings: { ...state.settings, selectedGenres: [], favoritesOnly: false },
        })),
      toggleBookmark: (id) =>
        set((state) => ({
          bookmarkedMovieIds: state.bookmarkedMovieIds.includes(id)
            ? state.bookmarkedMovieIds.filter((bookmarkId) => bookmarkId !== id)
            : [...state.bookmarkedMovieIds, id],
        })),
    }),
    {
      name: "movies-universe-prefs",
      storage: preferenceStorage,
      partialize: (state): PersistedState => ({
        viewMode: state.viewMode,
        settings: state.settings,
        hasSeenTutorial: state.hasSeenTutorial,
        hasSeenGridTutorial: state.hasSeenGridTutorial,
        bookmarkedMovieIds: state.bookmarkedMovieIds,
      }),
    }
  )
);

/** True while something covers the scene and flight input should be ignored. */
export const isSceneBlocked = () => {
  const s = useMovieStore.getState();
  return !!(
    s.selectedMovieId ||
    s.isSettingsOpen ||
    s.isHelpOpen ||
    s.isBookmarkDrawerOpen ||
    s.isPanelExpanded
  );
};
