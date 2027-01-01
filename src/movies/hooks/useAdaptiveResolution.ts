import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";

const SLOW_FRAME = 1 / 45;
const MIN_RATIO = 0.85;
const SAMPLE_FRAMES = 45;

/**
 * Trades resolution for frame rate on machines that cannot keep up. It only ever steps down:
 * oscillating between two sharpness levels is more distracting than either of them.
 */
export function useAdaptiveResolution(maxRatio: number) {
  const setDpr = useThree((s) => s.setDpr);
  const ratio = useRef(Math.min(window.devicePixelRatio || 1, maxRatio));
  const sample = useRef({ frames: 0, slow: 0 });

  useEffect(() => setDpr(ratio.current), [setDpr]);

  useFrame((_, delta) => {
    // Ignore the gap after a pause or a hidden tab.
    if (delta > 0.25) return;
    const s = sample.current;
    s.frames++;
    if (delta > SLOW_FRAME) s.slow++;
    if (s.frames < SAMPLE_FRAMES) return;
    if (s.slow > SAMPLE_FRAMES * 0.6 && ratio.current > MIN_RATIO) {
      ratio.current = Math.max(MIN_RATIO, ratio.current * 0.8);
      setDpr(ratio.current);
    }
    s.frames = s.slow = 0;
  });
}
