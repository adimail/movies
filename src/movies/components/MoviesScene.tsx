import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { flight } from "../flight";
import type { CardEntry, SpatialMovie } from "../types";
import { Atmosphere } from "./Atmosphere";
import { NoResults3D } from "./NoResults3D";
import { useAdaptiveResolution } from "../hooks/useAdaptiveResolution";
import { useSceneInteractions } from "../hooks/useSceneInteractions";
import { useCameraMotion } from "../hooks/useCameraMotion";
import { useInfiniteSpawner } from "../hooks/useInfiniteSpawner";
import { INSPECT_DISTANCE } from "../constants";

interface MoviesSceneProps {
  movies: SpatialMovie[];
}

export function MoviesScene({ movies }: MoviesSceneProps) {
  const scene = useThree((s) => s.scene);
  const containerRef = useRef<THREE.Group | null>(null);
  const cards = useRef<Map<string, CardEntry>>(new Map());
  const [signZ, setSignZ] = useState<number | null>(null);
  const isEmpty = movies.length === 0;

  useEffect(() => {
    const container = new THREE.Group();
    containerRef.current = container;
    scene.add(container);
    return () => {
      scene.remove(container);
      containerRef.current = null;
    };
  }, [scene]);

  // With nothing left to show, the sign appears right where you are looking.
  useEffect(() => {
    if (!isEmpty) {
      setSignZ(null);
      flight.minZ = -Infinity;
      return;
    }
    const z = flight.position.z - INSPECT_DISTANCE - 4;
    setSignZ(z);
    flight.thrust = 0;
    flight.minZ = z + 10;
    return () => {
      flight.minZ = -Infinity;
    };
  }, [isEmpty]);

  useAdaptiveResolution(1.75);
  useCameraMotion(cards);
  useInfiniteSpawner(movies, cards, containerRef);
  useSceneInteractions(cards);

  return (
    <>
      <Atmosphere />
      {signZ !== null && <NoResults3D z={signZ} />}
    </>
  );
}
