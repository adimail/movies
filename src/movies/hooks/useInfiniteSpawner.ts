import { useEffect, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp, damp, flight, START_Z } from "../flight";
import { useMovieStore } from "../store";
import type { CardEntry, SpatialMovie } from "../types";
import { cardTime, createCard, disposeCard, drainCardPool, setCardMovie } from "../utils/cardBuilder";
import { flushTextureUploads } from "../utils/textureUtils";
import { rankMoviesByDirection, seededRandom } from "../math";
import { findJumpCard } from "./useCameraMotion";
import {
  BASE_SPREAD_X,
  BASE_SPREAD_Y,
  CARDS_PER_WAVE,
  CULL_BEHIND,
  EVAL_THRESHOLD,
  FOG_FAR,
  MAX_CARDS,
  SPAWN_LOOKAHEAD,
  WAVES_PER_FRAME,
  WAVE_DEPTH,
} from "../constants";

/** How long a jump may wait for its movie to show up in the list, e.g. while filters clear. */
const JUMP_PATIENCE = 0.6;

const _toCard = new THREE.Vector3();
const _forward = new THREE.Vector3();

function placeCard(entry: CardEntry, spreadX: number, spreadY: number) {
  entry.restX = entry.tunnelCenterX + entry.jitterX * spreadX;
  entry.restY = entry.tunnelCenterY + entry.jitterY * spreadY;
}

export function useInfiniteSpawner(
  movies: SpatialMovie[],
  cards: RefObject<Map<string, CardEntry>>,
  containerRef: RefObject<THREE.Group | null>
) {
  const moviesRef = useRef(movies);
  const wave = useRef(0);
  const jumpCount = useRef(0);
  const jumpWait = useRef(0);
  const lastEvalZ = useRef(Infinity);
  const lastEvalCursor = useRef({ x: 0, y: 0 });
  const lastSpawnedWave = useRef(new Map<string, number>());

  useEffect(() => {
    const live = cards.current;
    return () => {
      live.forEach(disposeCard);
      live.clear();
      drainCardPool();
      flight.visibleMovies = [];
      lastEvalZ.current = Infinity;
    };
  }, [cards]);

  // A filter change rearranges the universe in place: cards that no longer match turn over to
  // reveal one that does, rippling outwards from the camera.
  useEffect(() => {
    moviesRef.current = movies;
    lastEvalZ.current = Infinity;
    lastSpawnedWave.current.clear();
    if (cards.current.size === 0) return;

    const allowed = new Map(movies.map((m) => [m.id, m]));
    const replacements = rankMoviesByDirection(
      movies,
      flight.cursor,
      useMovieStore.getState().settings.selectedGenres
    );
    let next = 0;
    for (const entry of cards.current.values()) {
      const showing = entry.flipTo ?? entry.movie;
      const current = allowed.get(showing.id);
      if (current && !entry.leaving) continue;
      entry.flipDelay = Math.abs(entry.restZ - flight.position.z) * 0.006;
      entry.leaving = replacements.length === 0;
      entry.flipTo = entry.leaving ? null : replacements[next++ % replacements.length];
      entry.flip = 0;
    }
  }, [movies, cards]);

  useFrame(({ gl, camera, clock, viewport }, rawDelta) => {
    const container = containerRef.current;
    if (!container) return;
    const dt = Math.min(rawDelta, 1 / 20);
    const state = useMovieStore.getState();
    const { density, cardScale, reduceMotion, selectedGenres } = state.settings;
    const time = clock.elapsedTime;
    cardTime.value = reduceMotion ? 0 : time;
    flushTextureUploads(gl);

    // A portrait screen sees a tall, narrow slice, so the cards fill that shape instead.
    const narrowness = 1 - clamp(viewport.aspect / 1.2, 0.45, 1);
    const spreadX = BASE_SPREAD_X * density * (1 - narrowness);
    const spreadY = BASE_SPREAD_Y * density * (1 + narrowness * 0.6);
    const camZ = camera.position.z;
    const activeId = state.jumpTargetMovieId ?? state.selectedMovieId;

    // A jump must always have somewhere to go: if no card of that movie is ahead, deal one.
    if (state.jumpTargetMovieId && !findJumpCard(cards.current, state.jumpTargetMovieId)) {
      const movie = moviesRef.current.find((m) => m.id === state.jumpTargetMovieId);
      if (movie) {
        const n = jumpCount.current++;
        const instanceId = `jump:${n}`;
        const entry = createCard(movie, {
          instanceId,
          tunnelCenterX: flight.position.x + (seededRandom(n * 13 + 5) - 0.5) * 26,
          tunnelCenterY: flight.position.y + (seededRandom(n * 17 + 9) - 0.5) * 16,
          jitterX: 0,
          jitterY: 0,
          worldZ: flight.position.z - 78,
          seed: 9000 + n * 11,
        });
        placeCard(entry, spreadX, spreadY);
        container.add(entry.mesh);
        cards.current.set(instanceId, entry);
        flight.jumpInstanceId = instanceId;
        jumpWait.current = 0;
      } else if ((jumpWait.current += dt) > JUMP_PATIENCE) {
        jumpWait.current = 0;
        state.setJumpTargetMovieId(null);
      }
    }

    const active = activeId ? findActive(cards.current, activeId) : null;
    let furthestBack = -Infinity;

    for (const entry of cards.current.values()) {
      const { mesh, uniforms } = entry;
      if (entry.worldZ > furthestBack) furthestBack = entry.worldZ;

      let targetX = entry.tunnelCenterX + entry.jitterX * spreadX;
      let targetY = entry.tunnelCenterY + entry.jitterY * spreadY;
      let targetZ = entry.worldZ;

      if (active && entry !== active) {
        // Neighbours part to give the focused card room.
        const dx = targetX - active.restX;
        const dy = targetY - active.restY;
        const distance = Math.hypot(dx, dy);
        const depth = Math.abs(entry.worldZ - active.worldZ);
        if (distance < 14 && depth < 25) {
          const push = (1 - distance / 14) * (1 - depth / 25);
          targetZ -= 18 * push;
          if (distance > 0.01) {
            targetX += (dx / distance) * 7.5 * push;
            targetY += (dy / distance) * 7.5 * push;
          }
        }
      }
      entry.restX = damp(entry.restX, targetX, 6, dt);
      entry.restY = damp(entry.restY, targetY, 6, dt);
      entry.restZ = damp(entry.restZ, targetZ, 6, dt);

      // Anything behind the lens or past the fog costs nothing.
      const ahead = camZ - entry.restZ;
      mesh.visible = ahead > -2 && ahead < FOG_FAR;

      let turn = 0;
      if (entry.flipTo || entry.leaving) {
        entry.flipDelay -= dt;
        if (entry.flipDelay <= 0) {
          const before = entry.flip;
          entry.flip = mesh.visible && !reduceMotion ? entry.flip + dt / 0.7 : 1;
          if (entry.leaving) {
            entry.appear = Math.max(0, 1 - entry.flip);
            if (entry.flip >= 1) {
              disposeCard(entry);
              cards.current.delete(entry.instanceId);
              continue;
            }
          } else if (before < 0.5 && entry.flip >= 0.5) {
            setCardMovie(entry, entry.flipTo!);
          }
          const t = clamp(entry.flip, 0, 1);
          const eased = t * t * (3 - 2 * t);
          // Edge-on at the halfway point, then in from the other side, so the back never shows.
          turn = (eased < 0.5 ? eased : eased - 1) * Math.PI;
          if (entry.flip >= 1) entry.flipTo = null;
        }
      }

      if (!entry.leaving) entry.appear = damp(entry.appear, 1, 4, dt);
      uniforms.uOpacity.value = entry.appear;
      if (entry.posterReady && uniforms.uReveal.value < 1) {
        uniforms.uReveal.value = Math.min(1, uniforms.uReveal.value + dt * 2.6);
      }
      if (!mesh.visible) continue;

      const hovered = entry.instanceId === flightHover.instanceId;
      entry.hover = damp(entry.hover, hovered ? 1 : 0, 10, dt);
      uniforms.uHover.value = entry.hover;
      entry.tiltX = damp(entry.tiltX, hovered && !reduceMotion ? -flightHover.v * 0.34 : 0, 8, dt);
      entry.tiltY = damp(entry.tiltY, hovered && !reduceMotion ? flightHover.u * 0.42 : 0, 8, dt);

      const sway = reduceMotion ? 0 : 1 - Math.max(entry.hover, entry === active ? 1 : 0);
      const phase = entry.seed;
      mesh.position.set(
        entry.restX + Math.sin(time * 0.31 + phase) * 0.16 * sway,
        entry.restY + Math.sin(time * 0.43 + phase * 1.7) * 0.2 * sway,
        entry.restZ
      );
      mesh.lookAt(camera.position);
      mesh.rotateY(entry.tiltY + Math.sin(time * 0.37 + phase * 2.1) * 0.09 * sway + turn);
      mesh.rotateX(entry.tiltX + Math.sin(time * 0.29 + phase * 1.3) * 0.05 * sway);
      mesh.scale.setScalar(
        cardScale * (1 + entry.hover * 0.06) * (0.82 + 0.18 * Math.min(1, entry.appear))
      );
    }

    flight.maxZ = Math.min(START_Z, furthestBack === -Infinity ? START_Z : furthestBack + 60);

    const cursor = flight.cursor;
    const turned =
      Math.hypot(cursor.x - lastEvalCursor.current.x, cursor.y - lastEvalCursor.current.y) >= 0.15;
    if (Math.abs(camZ - lastEvalZ.current) < EVAL_THRESHOLD && !turned) return;
    lastEvalZ.current = camZ;
    lastEvalCursor.current.x = cursor.x;
    lastEvalCursor.current.y = cursor.y;

    for (const [id, entry] of cards.current) {
      if (entry.worldZ > camZ + CULL_BEHIND) {
        disposeCard(entry);
        cards.current.delete(id);
      }
    }

    const allMovies = moviesRef.current;
    if (allMovies.length > 0) {
      camera.getWorldDirection(_forward);
      if (spawnAhead(allMovies, camera.position, selectedGenres)) {
        // More waves are due; continue on the next frame.
        lastEvalZ.current = Infinity;
      }
      trimCards(camera.position);
    }

    const shown = new Set<string>();
    for (const entry of cards.current.values()) shown.add(entry.movie.id);
    flight.visibleMovies = allMovies.filter((m) => shown.has(m.id));

    /** Builds the next waves of cards along the view direction. True when some are still missing. */
    function spawnAhead(pool: SpatialMovie[], from: THREE.Vector3, genres: string[]): boolean {
      let furthest = from.z - 5;
      for (const entry of cards.current.values()) {
        if (entry.worldZ >= furthest) continue;
        _toCard.set(entry.restX - from.x, entry.restY - from.y, entry.worldZ - from.z).normalize();
        if (_forward.dot(_toCard) > 0.75) furthest = entry.worldZ;
      }

      let waveZ = furthest - WAVE_DEPTH;
      const horizon = from.z - SPAWN_LOOKAHEAD;
      if (waveZ <= horizon) return false;

      const ranked = rankMoviesByDirection(pool, cursor, genres);
      const memory = Math.min(10, Math.floor(ranked.length / CARDS_PER_WAVE) - 1);
      const forwardZ = Math.min(_forward.z, -0.2);

      for (let built = 0; waveZ > horizon; built++, waveZ -= WAVE_DEPTH) {
        if (built === WAVES_PER_FRAME) return true;
        const index = wave.current++;

        for (let slot = 0; slot < CARDS_PER_WAVE; slot++) {
          const movie = pickMovie(ranked, index, slot, memory);
          const seed = index * 31 + slot * 7;
          const worldZ = waveZ + (seededRandom(seed + 200) - 0.5) * WAVE_DEPTH * 0.5;
          const t = (worldZ - from.z) / forwardZ;
          const entry = createCard(movie, {
            instanceId: `wave:${index}:${slot}`,
            tunnelCenterX: from.x + _forward.x * t,
            tunnelCenterY: from.y + _forward.y * t,
            jitterX: seededRandom(seed) - 0.5,
            jitterY: seededRandom(seed + 100) - 0.5,
            worldZ,
            seed,
          });
          placeCard(entry, spreadX, spreadY);
          container!.add(entry.mesh);
          cards.current.set(entry.instanceId, entry);
        }
      }
      return false;
    }

    /** The best-ranked movie that has not been dealt in the last few waves. */
    function pickMovie(ranked: SpatialMovie[], index: number, slot: number, memory: number) {
      const recent = lastSpawnedWave.current;
      for (let i = 0; i < ranked.length; i++) {
        const candidate = ranked[(index * CARDS_PER_WAVE + slot + i) % ranked.length];
        if (index - (recent.get(candidate.id) ?? -999) > memory) {
          recent.set(candidate.id, index);
          return candidate;
        }
      }
      return ranked[slot % ranked.length];
    }

    /** Keeps the scene bounded by dropping the cards furthest from the view direction. */
    function trimCards(from: THREE.Vector3) {
      const excess = cards.current.size - MAX_CARDS;
      if (excess <= 0) return;
      const byAngle = [...cards.current.values()].map((entry) => ({
        entry,
        dot: _forward.dot(
          _toCard.set(entry.restX - from.x, entry.restY - from.y, entry.restZ - from.z).normalize()
        ),
      }));
      byAngle.sort((a, b) => a.dot - b.dot);
      for (const { entry } of byAngle.slice(0, excess)) {
        disposeCard(entry);
        cards.current.delete(entry.instanceId);
      }
    }
  });
}

/** The card under the pointer and where on it the pointer is, -1..1 on both axes. */
export const flightHover = { instanceId: null as string | null, u: 0, v: 0 };

export function findActive(cards: Map<string, CardEntry>, movieId: string): CardEntry | null {
  const exact = flight.jumpInstanceId ? cards.get(flight.jumpInstanceId) : undefined;
  if (exact && exact.movie.id === movieId) return exact;
  let nearest: CardEntry | null = null;
  for (const entry of cards.values()) {
    if (entry.movie.id !== movieId || entry.restZ > flight.position.z) continue;
    if (!nearest || entry.restZ > nearest.restZ) nearest = entry;
  }
  return nearest;
}
