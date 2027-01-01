import { useEffect, useRef, type CSSProperties } from "react";
import { flight, onSteer } from "../flight";
import { useMovieStore } from "../store";

const POLES: { label: string; axis: "x" | "y"; sign: 1 | -1; style: CSSProperties }[] = [
  {
    label: "Light / Comedic",
    axis: "y",
    sign: 1,
    style: { top: "4.75rem", left: "50%", transform: "translateX(-50%)" },
  },
  {
    label: "Dark / Tense",
    axis: "y",
    sign: -1,
    style: { bottom: "1.75rem", left: "50%", transform: "translateX(-50%)" },
  },
  {
    label: "Grounded / Reality",
    axis: "x",
    sign: -1,
    style: { left: "1.75rem", top: "50%", writingMode: "vertical-rl", transform: "translateY(-50%) rotate(180deg)" },
  },
  {
    label: "Fantasy / Sci-Fi",
    axis: "x",
    sign: 1,
    style: { right: "1.75rem", top: "50%", writingMode: "vertical-rl", transform: "translateY(-50%)" },
  },
];

const opacityFor = (amount: number) => String(0.28 + Math.max(0, amount) * 0.72);

export function GenreCompass() {
  const isHidden = useMovieStore((s) => s.isPanelExpanded || s.selectedMovieId !== null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      POLES.forEach(({ axis, sign }, i) => {
        const pole = ref.current?.children[i] as HTMLElement | undefined;
        if (pole) pole.style.opacity = opacityFor(flight.cursor[axis] * sign);
      });
    };
    update();
    return onSteer(update);
  }, []);

  return (
    <div ref={ref} style={{ opacity: isHidden ? 0 : 1, transition: "opacity 0.3s" }} aria-hidden>
      {POLES.map(({ label, style }) => (
        <div key={label} className="compass" style={style}>
          {label}
        </div>
      ))}
    </div>
  );
}
