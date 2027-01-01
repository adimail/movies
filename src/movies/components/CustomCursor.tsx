import { useEffect, useRef } from "react";
import { damp, flight } from "../flight";
import { useMovieStore } from "../store";

/** A dot that is exactly where the pointer is, and a ring that trails it and grows over cards. */
export function CustomCursor() {
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current!;
    const ring = { x: flight.pointer.x, y: flight.pointer.y };
    let frame = 0;
    let last = 0;

    const animate = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const { x, y } = flight.pointer;
      ring.x = damp(ring.x, x, 22, dt);
      ring.y = damp(ring.y, y, 22, dt);
      dotRef.current!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      ringRef.current!.style.transform = `translate3d(${ring.x}px, ${ring.y}px, 0)`;
      // Sleeps once the ring has caught up instead of spinning forever.
      frame = Math.hypot(ring.x - x, ring.y - y) > 0.1 ? requestAnimationFrame(animate) : 0;
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(animate);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // Buttons and panels keep the system cursor, so step aside there.
      root.style.opacity = (e.target as Element).tagName === "CANVAS" ? "1" : "0";
      wake();
    };
    const onLeave = () => (root.style.opacity = "0");
    const onDown = () => root.setAttribute("data-pressed", "");
    const onUp = () => root.removeAttribute("data-pressed");
    const unsubscribe = useMovieStore.subscribe((s) =>
      root.toggleAttribute("data-active", s.hoveredMovieId !== null)
    );

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    document.documentElement.addEventListener("pointerleave", onLeave);
    wake();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={rootRef} className="cursor" aria-hidden>
      <div ref={ringRef} style={{ position: "absolute", willChange: "transform" }}>
        <div className="cursor-ring" />
      </div>
      <div ref={dotRef} style={{ position: "absolute", willChange: "transform" }}>
        <div className="cursor-dot" />
      </div>
    </div>
  );
}
