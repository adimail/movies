import type * as THREE from "three";

export const SCORE_KEYS = [
  "romance",
  "scifi",
  "thriller",
  "action",
  "drama",
  "mystery",
  "fantasy",
  "horror",
  "comedy",
  "historical",
  "gravitas",
  "visualSpectacle",
] as const;

export type MovieScores = number[];

export interface Movie {
  id: string;
  title: string;
  favorite: boolean;
  posterUrl: string;
  description: string;
  scores: MovieScores;
}

export interface SpatialMovie extends Movie {
  x: number;
  y: number;
  z: number;
}

export interface CardUniforms {
  [name: string]: THREE.IUniform;
  uMap: THREE.IUniform<THREE.Texture | null>;
  uCover: THREE.IUniform<THREE.Vector2>;
  uReveal: THREE.IUniform<number>;
  uHover: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uFavorite: THREE.IUniform<number>;
  uSeed: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

export interface CardEntry {
  instanceId: string;
  movie: SpatialMovie;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  uniforms: CardUniforms;
  releasePoster: (() => void) | null;
  posterReady: boolean;

  /** Axis of the flight tunnel this card was scattered around, and its offset from it (-0.5..0.5). */
  tunnelCenterX: number;
  tunnelCenterY: number;
  jitterX: number;
  jitterY: number;
  worldZ: number;
  seed: number;

  /** Resting position, before idle drift. The camera flies to this. */
  restX: number;
  restY: number;
  restZ: number;

  /** Spring-smoothed presentation state. */
  appear: number;
  hover: number;
  tiltX: number;
  tiltY: number;

  /** Flip to another movie (or away entirely, when `flipTo` is null) after a filter change. */
  flipTo: SpatialMovie | null;
  flip: number;
  flipDelay: number;
  leaving: boolean;
}
