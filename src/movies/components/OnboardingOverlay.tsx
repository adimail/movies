import * as m from "framer-motion/m";
import { Hand, MousePointer2, MousePointerClick, Move, Navigation, type LucideIcon } from "lucide-react";

const DESKTOP: [LucideIcon, string][] = [
  [MousePointer2, "Move the mouse to look around"],
  [Move, "Scroll to fly"],
  [MousePointerClick, "Click a card to inspect it"],
];

const TOUCH: [LucideIcon, string][] = [
  [Hand, "Drag to move, pinch to fly"],
  [Navigation, "Steer with the stick, hold Fly"],
  [MousePointerClick, "Tap a card to inspect it"],
];

/** Goes away on the first flight input; whoever handles that input marks the tutorial as seen. */
export function OnboardingOverlay({ isMobile }: { isMobile: boolean }) {
  return (
    <m.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0, transition: { delay: 1.1, duration: 0.6, ease: [0.22, 1, 0.36, 1] } }}
      exit={{ opacity: 0, scale: 1.12, transition: { duration: 0.45, ease: "easeOut" } }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 30,
        display: "grid",
        placeItems: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          padding: "1.75rem 2rem",
          borderRadius: 14,
          border: "1px solid var(--line)",
          background: "rgba(11, 11, 12, 0.94)",
          marginBottom: isMobile ? "9rem" : 0,
        }}
      >
        <div style={{ marginBottom: "1.25rem", fontFamily: "var(--serif)", fontSize: "1.25rem" }}>
          Welcome to the universe
        </div>
        <div style={{ display: "grid", gap: "0.85rem" }}>
          {(isMobile ? TOUCH : DESKTOP).map(([Icon, text]) => (
            <div
              key={text}
              style={{ display: "flex", alignItems: "center", gap: "0.85rem", fontSize: "0.8125rem", color: "var(--ink-2)" }}
            >
              <Icon size={17} color="var(--gold)" />
              {text}
            </div>
          ))}
        </div>
      </div>
    </m.div>
  );
}
