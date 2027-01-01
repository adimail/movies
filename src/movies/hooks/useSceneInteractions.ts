import { useEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { flight, holdPosition } from "../flight";
import { isSceneBlocked, useMovieStore } from "../store";
import type { CardEntry } from "../types";
import { CARD_HEIGHT, CARD_WIDTH, isOnCard } from "../utils/cardBuilder";
import { registerOriginProvider, type ScreenRect } from "../utils/transitionOrigin";
import { findActive, flightHover } from "./useInfiniteSpawner";
import { INSPECT_DISTANCE, WHEEL_DISTANCE, WHEEL_FRICTION } from "../constants";

const TAP_SLOP = 8;
const _ndc = new THREE.Vector2();
const _corner = new THREE.Vector3();
const _meshes: THREE.Object3D[] = [];
const _byMesh = new Map<THREE.Object3D, CardEntry>();

/** Turns a distance to travel into the momentum that covers it while coasting to a stop. */
export function pushForward(distance: number) {
  const { flightSpeed, invertScroll } = useMovieStore.getState().settings;
  flight.thrust += distance * flightSpeed * (invertScroll ? -1 : 1) * WHEEL_FRICTION;
}

export function useSceneInteractions(cards: RefObject<Map<string, CardEntry>>) {
  const overCanvas = useRef(false);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const raycaster = useThree((s) => s.raycaster);

  useEffect(() => {
    const canvas = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    let pinch = 0;

    const pick = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      _ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2
      );
      return pickCard(raycaster, camera, cards.current);
    };

    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) travelled = 0;
      if (pointers.size === 2) pinch = spread();
      if (e.pointerType === "touch") canvas.setPointerCapture(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last.x = e.clientX;
      last.y = e.clientY;
      travelled += Math.hypot(dx, dy);
      if (e.pointerType !== "touch" || travelled < TAP_SLOP || isSceneBlocked()) return;

      const state = useMovieStore.getState();
      if (state.jumpTargetMovieId) {
        state.setJumpTargetMovieId(null);
        holdPosition();
      }
      if (!state.hasSeenTutorial) state.setHasSeenTutorial(true);

      if (pointers.size >= 2) {
        // Spread to fly in, pinch to back out.
        const now = spread();
        flight.thrust += (now - pinch) * WHEEL_DISTANCE * 3 * WHEEL_FRICTION;
        pinch = now;
      } else {
        // Drag the universe with one finger; cards at inspection distance track it exactly.
        const fov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
        const perPixel = (2 * Math.tan(fov / 2) * INSPECT_DISTANCE * 1.4) / canvas.clientHeight;
        flight.target.x -= dx * perPixel;
        flight.target.y += dy * perPixel;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size > 0 || travelled > TAP_SLOP) return;
      const state = useMovieStore.getState();
      if (isSceneBlocked()) return;

      const hit = pick(e.clientX, e.clientY);
      if (hit) {
        flight.jumpInstanceId = hit.entry.instanceId;
        state.setJumpTargetMovieId(hit.entry.movie.id, true);
      } else if (state.jumpTargetMovieId) {
        state.setJumpTargetMovieId(null);
        holdPosition();
      }
    };

    const onCancel = (e: PointerEvent) => pointers.delete(e.pointerId);
    const onEnter = () => (overCanvas.current = true);
    const onLeave = () => (overCanvas.current = false);

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("pointerover", onEnter);
    canvas.addEventListener("pointerleave", onLeave);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("pointerover", onEnter);
      canvas.removeEventListener("pointerleave", onLeave);
      flightHover.instanceId = null;
    };
  }, [gl, camera, raycaster, cards]);

  useEffect(() => {
    const lifted = new Map<string, CardEntry>();
    return registerOriginProvider({
      rect: (movieId) => {
        const entry = lifted.get(movieId) ?? findActive(cards.current, movieId);
        return entry ? projectCard(entry, camera, gl.domElement) : null;
      },
      setLifted: (movieId, isLifted) => {
        const entry = lifted.get(movieId) ?? findActive(cards.current, movieId);
        if (!entry) return;
        entry.mesh.layers.set(isLifted ? 1 : 0);
        if (isLifted) lifted.set(movieId, entry);
        else lifted.delete(movieId);
      },
    });
  }, [camera, gl, cards]);

  // Hover follows the scene as well as the pointer: cards drift under a resting cursor too.
  useFrame(() => {
    const state = useMovieStore.getState();
    const { pointer } = flight;
    const canHover =
      overCanvas.current && !state.isMobile && !isSceneBlocked() && !state.jumpTargetMovieId;

    let hit: ReturnType<typeof pickCard> = null;
    if (canHover && flight.warp < 0.35) {
      _ndc.set(
        (pointer.x / window.innerWidth) * 2 - 1,
        1 - (pointer.y / window.innerHeight) * 2
      );
      hit = pickCard(raycaster, camera, cards.current);
    }

    flightHover.instanceId = hit?.entry.instanceId ?? null;
    if (hit) {
      flightHover.u = hit.u;
      flightHover.v = hit.v;
    }
    const hoveredId = hit?.entry.movie.id ?? null;
    if (state.hoveredMovieId !== hoveredId) state.setHoveredMovieId(hoveredId);
  });
}

function pickCard(
  raycaster: THREE.Raycaster,
  camera: THREE.Camera,
  cards: Map<string, CardEntry>
): { entry: CardEntry; u: number; v: number } | null {
  _meshes.length = 0;
  _byMesh.clear();
  for (const entry of cards.values()) {
    if (!entry.mesh.visible || entry.leaving || entry.appear < 0.3) continue;
    _meshes.push(entry.mesh);
    _byMesh.set(entry.mesh, entry);
  }
  raycaster.setFromCamera(_ndc, camera);
  for (const hit of raycaster.intersectObjects(_meshes, false)) {
    const entry = _byMesh.get(hit.object)!;
    if (hit.distance < 4 || hit.distance > 85 || !isOnCard(hit, entry)) continue;
    const { width, height } = entry.mesh.geometry.parameters;
    return {
      entry,
      u: ((hit.uv!.x - 0.5) * width) / (CARD_WIDTH / 2),
      v: ((hit.uv!.y - 0.5) * height) / (CARD_HEIGHT / 2),
    };
  }
  return null;
}

function projectCard(
  entry: CardEntry,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement
): ScreenRect | null {
  const bounds = canvas.getBoundingClientRect();
  entry.mesh.updateMatrixWorld();
  camera.updateMatrixWorld();

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    _corner.set((sx * CARD_WIDTH) / 2, (sy * CARD_HEIGHT) / 2, 0);
    _corner.applyMatrix4(entry.mesh.matrixWorld).project(camera);
    if (_corner.z > 1) return null;
    const x = bounds.left + ((_corner.x + 1) / 2) * bounds.width;
    const y = bounds.top + ((1 - _corner.y) / 2) * bounds.height;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, width: right - left, height: bottom - top };
}
