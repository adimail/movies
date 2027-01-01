/**
 * Per-frame flight state.
 *
 * Everything in here changes up to 60-120 times a second, so it deliberately lives outside React
 * and zustand: writing to it never re-renders a component and never touches localStorage.
 * Render loops read it directly; the few DOM widgets that care subscribe through `onSteer`.
 */
import type { SpatialMovie } from "./types";

export const START_Z = 15;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const flight = {
  /** Where the rig is heading. */
  target: { x: 0, y: 0, z: START_Z } as Vec3,
  /** Smoothed rig position, before parallax. */
  position: { x: 0, y: 0, z: START_Z } as Vec3,
  /** Rig velocity in units per second (state of the smoothing spring). */
  velocity: { x: 0, y: 0, z: 0 } as Vec3,

  /** Coasting speed left over from wheel and pinch input. */
  thrust: 0,
  /** Held throttle, -1..1, from the arrow keys or the FLY button. */
  throttle: 0,
  /** Throttle after easing, in units per second. */
  cruise: 0,
  /** Held sideways input, -1..1. */
  strafe: { x: 0, y: 0 },

  /** Steering input in normalised device coordinates. */
  cursor: { x: 0, y: 0 },
  /** Steering after smoothing. */
  steer: { x: 0, y: 0 },
  /** Last pointer position in client pixels. */
  pointer: { x: -200, y: -200 },

  /** 0..1 speed used by the warp effects and the ambient audio. */
  warp: 0,

  /** How far back and forward the rig may travel. */
  maxZ: START_Z,
  minZ: -Infinity,

  /** The exact card that was clicked; cleared when the jump came from search or a shortcut. */
  jumpInstanceId: null as string | null,

  /** Movies that currently have a card in the scene. */
  visibleMovies: [] as SpatialMovie[],
};

const steerListeners = new Set<() => void>();
let steerFrame = 0;

/** Runs `listener` at most once per frame after the steering or the pointer changed. */
export function onSteer(listener: () => void) {
  steerListeners.add(listener);
  return () => {
    steerListeners.delete(listener);
  };
}

function notifySteer() {
  if (steerFrame || steerListeners.size === 0) return;
  steerFrame = requestAnimationFrame(() => {
    steerFrame = 0;
    steerListeners.forEach((listener) => listener());
  });
}

export function setSteer(x: number, y: number) {
  flight.cursor.x = x;
  flight.cursor.y = y;
  notifySteer();
}

export function setPointer(clientX: number, clientY: number) {
  flight.pointer.x = clientX;
  flight.pointer.y = clientY;
  setSteer((clientX / window.innerWidth) * 2 - 1, 1 - (clientY / window.innerHeight) * 2);
}

/** Drops all momentum and parks the target where the rig currently is. */
export function holdPosition() {
  flight.target.x = flight.position.x;
  flight.target.y = flight.position.y;
  flight.target.z = flight.position.z;
  flight.thrust = 0;
  flight.jumpInstanceId = null;
}

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/** Exponential smoothing that behaves the same at any refresh rate. */
export const damp = (from: number, to: number, lambda: number, dt: number) =>
  to + (from - to) * Math.exp(-lambda * dt);

/**
 * Critically damped spring: accelerates, cruises and settles without overshoot.
 * `velocity[axis]` carries over between calls, so retargeting mid-flight never causes a jolt.
 */
export function smoothDamp(
  position: Vec3,
  target: Vec3,
  velocity: Vec3,
  axis: keyof Vec3,
  smoothTime: number,
  maxSpeed: number,
  dt: number
) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxDelta = maxSpeed * smoothTime;
  const delta = clamp(position[axis] - target[axis], -maxDelta, maxDelta);
  const goal = position[axis] - delta;
  const temp = (velocity[axis] + omega * delta) * dt;
  velocity[axis] = (velocity[axis] - omega * temp) * decay;
  position[axis] = goal + (delta + temp) * decay;
}
