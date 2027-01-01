import type { ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Bookmark, Box, HelpCircle, LayoutGrid, Library, Settings, X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { useMovieStore } from "../store";

export const VIEWS = [
  { to: "/", label: "3D space", icon: Box },
  { to: "/grid", label: "Grid", icon: LayoutGrid },
  { to: "/shelf", label: "Shelf", icon: Library },
] as const;

function MenuButton({
  id,
  label,
  isOpen,
  onToggle,
  icon,
  children,
}: {
  id: string;
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      className="icon-btn"
      aria-label={label}
      aria-expanded={isOpen}
      title={label}
      onClick={onToggle}
    >
      <span key={String(isOpen)} className="icon-swap">
        {isOpen ? <X size={18} /> : icon}
      </span>
      {children}
    </button>
  );
}

export function TopBar() {
  const { pathname } = useLocation();
  const s = useMovieStore(
    useShallow((state) => ({
      isMobile: state.isMobile,
      isSettingsOpen: state.isSettingsOpen,
      isHelpOpen: state.isHelpOpen,
      isBookmarkDrawerOpen: state.isBookmarkDrawerOpen,
      setSettingsOpen: state.setSettingsOpen,
      setHelpOpen: state.setHelpOpen,
      setBookmarkDrawerOpen: state.setBookmarkDrawerOpen,
      setHasSeenGridTutorial: state.setHasSeenGridTutorial,
      showCoachMark: state.hasSeenTutorial && !state.hasSeenGridTutorial,
      filterCount: state.settings.selectedGenres.length + (state.settings.favoritesOnly ? 1 : 0),
      bookmarkCount: state.bookmarkedMovieIds.length,
    }))
  );
  const activeView = Math.max(
    0,
    VIEWS.findIndex((view) => view.to === pathname)
  );

  return (
    <>
      <div className="topbar-left">
        <a
          href="https://adimail.github.io/"
          target="_blank"
          rel="noopener noreferrer"
          className="icon-btn logo"
          aria-label="Aditya's website"
          style={{ overflow: "hidden" }}
        >
          <img
            src="https://adimail.github.io/sonchafa.png"
            alt=""
            width={40}
            height={40}
            decoding="async"
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </a>
      </div>

      <div className="topbar-right">
        <nav className="view-switch" aria-label="View">
          <span
            className="view-switch-thumb"
            style={{ transform: `translateX(${activeView * 100}%)` }}
          />
          {VIEWS.map(({ to, label, icon: Icon }, i) => (
            <Link
              key={to}
              to={to}
              aria-label={label}
              aria-current={i === activeView ? "page" : undefined}
              title={label}
              onClick={() => to !== "/" && s.setHasSeenGridTutorial(true)}
            >
              <Icon size={17} />
            </Link>
          ))}
          {s.showCoachMark && pathname === "/" && (
            <span className="coach-mark">Try the grid and the shelf</span>
          )}
        </nav>

        <MenuButton
          id="bookmark-btn"
          label="Bookmarks"
          isOpen={s.isBookmarkDrawerOpen}
          onToggle={() => s.setBookmarkDrawerOpen(!s.isBookmarkDrawerOpen)}
          icon={
            <Bookmark
              key={s.bookmarkCount}
              size={18}
              fill={s.bookmarkCount > 0 ? "currentColor" : "none"}
            />
          }
        />
        {!s.isMobile && (
          <MenuButton
            id="help-btn"
            label="Help"
            isOpen={s.isHelpOpen}
            onToggle={() => s.setHelpOpen(!s.isHelpOpen)}
            icon={<HelpCircle size={18} />}
          />
        )}
        <MenuButton
          id="settings-btn"
          label="Settings"
          isOpen={s.isSettingsOpen}
          onToggle={() => s.setSettingsOpen(!s.isSettingsOpen)}
          icon={<Settings size={18} />}
        >
          {s.filterCount > 0 && !s.isSettingsOpen && (
            <span key={s.filterCount} className="badge">
              {s.filterCount}
            </span>
          )}
        </MenuButton>
      </div>
    </>
  );
}
