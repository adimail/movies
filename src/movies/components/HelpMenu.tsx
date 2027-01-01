import { useCallback, type ReactNode } from "react";
import { MousePointer2, Move, Sparkles } from "lucide-react";
import { useMovieStore } from "../store";
import { Panel } from "./Panel";

function Item({ icon, title, desc }: { icon: ReactNode; title: string; desc: string }) {
  return (
    <div style={{ display: "flex", gap: "0.85rem", marginBottom: "1rem" }}>
      <div style={{ flexShrink: 0, paddingTop: "0.1rem", color: "var(--gold)" }}>{icon}</div>
      <div style={{ fontSize: "0.8125rem" }}>
        {title}
        <div style={{ marginTop: "0.2rem", color: "var(--ink-3)", fontSize: "0.75rem" }}>{desc}</div>
      </div>
    </div>
  );
}

const SHORTCUTS: [string[], string][] = [
  [["Space"], "Random movie"],
  [["⌘", "K"], "Search"],
  [["↑", "↓"], "Fly forward and back (3D)"],
  [["←", "→"], "Move sideways, or browse movies"],
  [["1", "2", "3"], "3D, grid, shelf"],
  [["S"], "Settings"],
  [["Esc"], "Close or stop"],
  [["?"], "This panel"],
];

export function HelpMenu() {
  const setHelpOpen = useMovieStore((s) => s.setHelpOpen);
  const close = useCallback(() => setHelpOpen(false), [setHelpOpen]);

  return (
    <Panel title="How to navigate" anchorId="help-btn" onClose={close} style={{ right: "3.75rem" }}>
      <section className="panel-section">
        <Item
          icon={<MousePointer2 size={16} />}
          title="Look around"
          desc="Move the mouse. Where you point is also where you drift."
        />
        <Item
          icon={<Move size={16} />}
          title="Fly"
          desc="Scroll to glide forward or back. Right leads to fantasy, left to reality, up to lighter films, down to darker ones."
        />
        <Item
          icon={<Sparkles size={16} />}
          title="Inspect"
          desc="Click a card to fly to it and open its details. Gold cards are favorites."
        />
      </section>
      <section className="panel-section">
        <div className="panel-section-title">Keyboard</div>
        {SHORTCUTS.map(([keys, label]) => (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              marginBottom: "0.5rem",
              fontSize: "0.75rem",
              color: "var(--ink-2)",
            }}
          >
            {label}
            <span style={{ display: "flex", gap: "0.25rem" }}>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </span>
          </div>
        ))}
      </section>
    </Panel>
  );
}
