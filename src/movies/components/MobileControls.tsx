import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Navigation, Shuffle } from "lucide-react";
import { clamp, damp, flight, holdPosition, setSteer } from "../flight";
import { useMovieStore } from "../store";

const KNOB_RANGE = 38;

function takeControl() {
  const state = useMovieStore.getState();
  if (state.jumpTargetMovieId) {
    state.setJumpTargetMovieId(null);
    holdPosition();
  }
  if (!state.hasSeenTutorial) state.setHasSeenTutorial(true);
}

/** An analogue stick: steers in proportion to how far it is pushed and springs back on release. */
function Joystick() {
  const knobRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const isHeld = useRef(false);
  const frame = useRef(0);

  const place = (x: number, y: number) => {
    setSteer(x, y);
    flight.strafe.x = x * 0.7;
    flight.strafe.y = y * 0.7;
    knobRef.current!.style.transform = `translate3d(${x * KNOB_RANGE}px, ${-y * KNOB_RANGE}px, 0)`;
  };

  const track = (e: ReactPointerEvent) => {
    const bounds = baseRef.current!.getBoundingClientRect();
    const x = (e.clientX - bounds.left - bounds.width / 2) / KNOB_RANGE;
    const y = (e.clientY - bounds.top - bounds.height / 2) / KNOB_RANGE;
    const reach = Math.max(1, Math.hypot(x, y));
    place(x / reach, -y / reach);
  };

  const release = () => {
    if (!isHeld.current) return;
    isHeld.current = false;
    let last = performance.now();
    const settle = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const x = damp(flight.cursor.x, 0, 14, dt);
      const y = damp(flight.cursor.y, 0, 14, dt);
      if (Math.hypot(x, y) < 0.01) place(0, 0);
      else {
        place(x, y);
        frame.current = requestAnimationFrame(settle);
      }
    };
    frame.current = requestAnimationFrame(settle);
  };

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      flight.strafe.x = flight.strafe.y = 0;
    },
    []
  );

  return (
    <div
      ref={baseRef}
      className="joystick"
      role="application"
      aria-label="Steering stick"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        cancelAnimationFrame(frame.current);
        isHeld.current = true;
        takeControl();
        track(e);
      }}
      onPointerMove={(e) => isHeld.current && track(e)}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div ref={knobRef} className="joystick-knob" />
    </div>
  );
}

export function MobileControls({ onRandomJump }: { onRandomJump: () => void }) {
  const [isFlying, setIsFlying] = useState(false);

  const fly = (on: boolean) => {
    flight.throttle = on ? 1 : 0;
    setIsFlying(on);
  };

  useEffect(
    () => () => {
      flight.throttle = 0;
    },
    []
  );

  return (
    <div className="touch-controls">
      <Joystick />
      <div style={{ display: "grid", gap: "0.75rem", justifyItems: "center" }}>
        <button
          type="button"
          className="fly-btn"
          data-active={isFlying || undefined}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            takeControl();
            navigator.vibrate?.(8);
            fly(true);
          }}
          onPointerUp={() => fly(false)}
          onPointerCancel={() => fly(false)}
        >
          <Navigation size={22} style={{ transform: "rotate(-45deg)" }} />
          Fly
        </button>
        <button type="button" className="jump-btn" onClick={onRandomJump}>
          <Shuffle size={14} />
          Jump
        </button>
      </div>
    </div>
  );
}
