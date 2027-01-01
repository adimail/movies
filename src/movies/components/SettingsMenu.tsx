import { useCallback, type CSSProperties, type ReactNode } from "react";
import { RefreshCcw, Star } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { defaultSettings, useMovieStore } from "../store";
import { SCORE_KEYS } from "../types";
import { genreLabel } from "../utils/filterUtils";
import { Panel } from "./Panel";

function Switch({
  value,
  onChange,
  children,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      className="switch-row"
      onClick={() => onChange(!value)}
    >
      <span>{children}</span>
      <span className="switch" />
    </button>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <label style={{ display: "block", marginBottom: "0.85rem" }}>
      <span
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: "0.25rem",
          fontSize: "0.8125rem",
          color: "var(--ink-2)",
        }}
      >
        <span>{label}</span>
        <span style={{ color: "var(--ink-3)" }}>{value.toFixed(1)}×</span>
      </span>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={0.1}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ "--fill": fill } as CSSProperties}
      />
    </label>
  );
}

export function SettingsMenu({ matchCount }: { matchCount: number }) {
  const { settings, updateSettings, toggleGenre, clearFilters, setSettingsOpen } = useMovieStore(
    useShallow((s) => ({
      settings: s.settings,
      updateSettings: s.updateSettings,
      toggleGenre: s.toggleGenre,
      clearFilters: s.clearFilters,
      setSettingsOpen: s.setSettingsOpen,
    }))
  );
  const { selectedGenres, favoritesOnly } = settings;
  const isFiltering = favoritesOnly || selectedGenres.length > 0;
  const close = useCallback(() => setSettingsOpen(false), [setSettingsOpen]);

  return (
    <Panel title="Settings" anchorId="settings-btn" onClose={close} style={{ right: "0.75rem" }}>
      <section className="panel-section">
        <div className="panel-section-title">
          <span aria-live="polite">
            {matchCount} {matchCount === 1 ? "movie" : "movies"}
          </span>
          {isFiltering && (
            <button type="button" className="text-btn" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
        <Switch value={favoritesOnly} onChange={(v) => updateSettings({ favoritesOnly: v })}>
          <Star
            size={15}
            color={favoritesOnly ? "var(--gold)" : "currentColor"}
            fill={favoritesOnly ? "var(--gold)" : "none"}
          />
          Only favorites
        </Switch>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.6rem" }}>
          {SCORE_KEYS.map((key) => {
            const active = selectedGenres.includes(key);
            return (
              <button
                key={key}
                type="button"
                className="chip"
                aria-pressed={active}
                onClick={() => toggleGenre(key)}
              >
                {genreLabel(key)}
              </button>
            );
          })}
        </div>
      </section>

      <section className="panel-section">
        <div className="panel-section-title">3D space</div>
        <SliderRow
          label="Spread"
          value={settings.density}
          min={0.3}
          max={2.5}
          onChange={(v) => updateSettings({ density: v })}
        />
        <SliderRow
          label="Card size"
          value={settings.cardScale}
          min={0.4}
          max={2}
          onChange={(v) => updateSettings({ cardScale: v })}
        />
        <SliderRow
          label="Flight speed"
          value={settings.flightSpeed}
          min={0.2}
          max={3}
          onChange={(v) => updateSettings({ flightSpeed: v })}
        />
      </section>

      <section className="panel-section">
        <div className="panel-section-title">Comfort</div>
        <Switch value={settings.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })}>
          Reduce motion
        </Switch>
        <Switch value={settings.invertScroll} onChange={(v) => updateSettings({ invertScroll: v })}>
          Invert scroll direction
        </Switch>
        <Switch value={!settings.muted} onChange={(v) => updateSettings({ muted: !v })}>
          Ambient audio
        </Switch>
      </section>

      <button type="button" className="wide-btn" onClick={() => updateSettings(defaultSettings)}>
        <RefreshCcw size={14} />
        Reset all settings
      </button>
    </Panel>
  );
}
