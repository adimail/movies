import { useEffect, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { clamp, damp, flight, smoothDamp } from "../flight";
import { useMovieStore } from "../store";
import type { CardEntry } from "../types";
import {
  CRUISE_SPEED,
  DRIFT_X,
  DRIFT_Y,
  INSPECT_DISTANCE,
  MAX_THRUST,
  PARALLAX_RANGE,
  STRAFE_SPEED,
  WHEEL_FRICTION,
} from "../constants";

const BASE_FOV = 60;
/** How far behind its resting place the camera starts when the scene opens. */
const INTRO_DISTANCE = 26;
const STEER_DEADZONE = 0.15;

/** The card a jump is heading for: the one that was clicked, or the nearest one ahead. */
export function findJumpCard(cards: Map<string, CardEntry>, movieId: string): CardEntry | null {
  const clicked = flight.jumpInstanceId ? cards.get(flight.jumpInstanceId) : undefined;
  if (clicked && clicked.movie.id === movieId && !clicked.leaving) return clicked;

  let nearest: CardEntry | null = null;
  for (const entry of cards.values()) {
    if (entry.movie.id !== movieId || entry.leaving || entry.flipTo) continue;
    if (entry.restZ > flight.position.z - 6) continue;
    if (!nearest || entry.restZ > nearest.restZ) nearest = entry;
  }
  return nearest;
}

export function useCameraMotion(cards: RefObject<Map<string, CardEntry>>) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;

  useEffect(() => {
    camera.rotation.order = "YXZ";
    flight.target.z = Math.min(flight.target.z, flight.maxZ);
    flight.position.x = flight.target.x;
    flight.position.y = flight.target.y;
    flight.position.z = flight.target.z;
    flight.velocity.x = flight.velocity.y = flight.velocity.z = 0;
    flight.thrust = flight.cruise = flight.throttle = 0;
    if (!useMovieStore.getState().settings.reduceMotion) flight.position.z += INTRO_DISTANCE;
    intro = 1;
    focus = 0;
  }, [camera]);

  useFrame((_, rawDelta) => {
    // A background tab can hand back a huge delta; never integrate more than a few frames of it.
    const dt = Math.min(rawDelta, 1 / 20);
    const state = useMovieStore.getState();
    const { reduceMotion, flightSpeed } = state.settings;
    const { target, position, velocity, steer, cursor } = flight;

    steer.x = damp(steer.x, cursor.x, 6, dt);
    steer.y = damp(steer.y, cursor.y, 6, dt);

    const jumping = state.jumpTargetMovieId;
    const inspecting = state.selectedMovieId !== null;
    const jumpCard = jumping ? findJumpCard(cards.current, jumping) : null;

    if (jumpCard) {
      target.x = jumpCard.restX;
      target.y = jumpCard.restY;
      target.z = jumpCard.restZ + INSPECT_DISTANCE;
      flight.thrust = flight.cruise = 0;
      intro = 0;
    } else if (!inspecting) {
      flight.thrust *= Math.exp(-WHEEL_FRICTION * dt);
      if (Math.abs(flight.thrust) < 0.02) flight.thrust = 0;
      flight.thrust = clamp(flight.thrust, -MAX_THRUST, MAX_THRUST);
      flight.cruise = damp(
        flight.cruise,
        flight.throttle * CRUISE_SPEED * flightSpeed,
        flight.throttle !== 0 ? 2.5 : 4.5,
        dt
      );

      const travelled = (flight.thrust + flight.cruise) * dt;
      const nextZ = clamp(target.z - travelled, flight.minZ, flight.maxZ);
      const moved = Math.abs(nextZ - target.z);
      if (nextZ !== target.z - travelled) flight.thrust = 0;
      target.z = nextZ;

      // Steering bends the path, so it keeps curving for as long as the glide lasts.
      const reach = Math.hypot(steer.x, steer.y);
      const bend = Math.max(0, reach - STEER_DEADZONE) / (1 - STEER_DEADZONE) / (reach || 1);
      target.x += steer.x * bend * moved * DRIFT_X + flight.strafe.x * STRAFE_SPEED * dt;
      target.y += steer.y * bend * moved * DRIFT_Y + flight.strafe.y * STRAFE_SPEED * dt;
    }

    intro = damp(intro, 0, 1.6, dt);
    const smoothTime = reduceMotion ? 0.08 : jumpCard ? 0.34 : 0.14 + intro * 0.7;
    const maxSpeed = jumpCard ? 190 : 400;
    smoothDamp(position, target, velocity, "x", smoothTime, maxSpeed, dt);
    smoothDamp(position, target, velocity, "y", smoothTime, maxSpeed, dt);
    smoothDamp(position, target, velocity, "z", smoothTime, maxSpeed, dt);

    if (jumpCard && jumping) {
      const remaining = Math.hypot(
        target.x - position.x,
        target.y - position.y,
        target.z - position.z
      );
      if (remaining < 0.7) {
        if (state.openDetailsOnJump) {
          flight.jumpInstanceId = jumpCard.instanceId;
          state.setSelectedMovieId(jumping);
        }
        state.setJumpTargetMovieId(null);
      }
    }

    const speed = Math.abs(velocity.z);
    flight.warp = damp(flight.warp, clamp((speed - 6) / 110, 0, 1), 6, dt);

    // While closing in on a card the free-look fades out, so it lands dead centre.
    focus = damp(focus, jumpCard || inspecting ? 1 : 0, jumpCard ? 5 : 3, dt);
    const menuOpen = state.isSettingsOpen || state.isHelpOpen || state.isBookmarkDrawerOpen;
    const look = reduceMotion ? 0 : (1 - focus) * (menuOpen ? 0.5 : 1);
    freedom = damp(freedom, look, 8, dt);

    const offsetX = steer.x * PARALLAX_RANGE * freedom;
    const offsetY = steer.y * PARALLAX_RANGE * freedom;
    camera.position.set(position.x + offsetX, position.y + offsetY, position.z);

    const yaw = -Math.atan2(steer.x * 8 * freedom - offsetX, 20);
    const pitch = Math.atan2(steer.y * 8 * freedom - offsetY, 20);
    const bank = reduceMotion ? 0 : clamp(-velocity.x * 0.006, -0.14, 0.14) * (1 - focus * 0.5);
    roll = damp(roll, bank, 5, dt);
    camera.rotation.set(pitch, yaw, roll);

    const fov = BASE_FOV + (reduceMotion ? 0 : flight.warp * 14);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });
}

/** Presentation state of the single camera rig. */
let intro = 1;
let focus = 0;
let freedom = 1;
let roll = 0;
