import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { damp, flight } from "../flight";
import { useMovieStore } from "../store";
import { getActiveFiltersText } from "../utils/filterUtils";

function drawTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.Texture {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function NoResults3D({ z }: { z: number }) {
  const settings = useMovieStore((s) => s.settings);
  const clearFilters = useMovieStore((s) => s.clearFilters);
  const [hovered, setHovered] = useState(false);
  const groupRef = useRef<THREE.Group>(null);
  const appear = useRef(0);
  const panelMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const buttonMaterial = useRef<THREE.MeshBasicMaterial>(null);

  const panelTexture = useMemo(() => {
    const filters = getActiveFiltersText(settings).join(" + ").toLowerCase() || "the filters";
    return drawTexture(2048, 1024, (ctx) => {
      ctx.fillStyle = "#ebe8e1";
      ctx.font = "116px Georgia, serif";
      ctx.fillText("Empty void", 1024, 600);
      ctx.fillStyle = "#9a958b";
      ctx.font = "54px monospace";
      ctx.fillText(`No movie matches ${filters}.`, 1024, 760, 1960);
    });
  }, [settings]);

  const buttonTexture = useMemo(
    () =>
      drawTexture(1024, 256, (ctx) => {
        ctx.beginPath();
        ctx.roundRect(4, 4, 1016, 248, 48);
        ctx.fillStyle = hovered ? "rgba(215, 160, 80, 0.28)" : "rgba(215, 160, 80, 0.12)";
        ctx.fill();
        ctx.strokeStyle = hovered ? "#d7a050" : "rgba(215, 160, 80, 0.5)";
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = "#f0c27e";
        ctx.font = "76px monospace";
        ctx.fillText("Clear filters", 512, 132);
      }),
    [hovered]
  );

  useEffect(() => () => panelTexture.dispose(), [panelTexture]);
  useEffect(() => () => buttonTexture.dispose(), [buttonTexture]);

  useFrame(({ camera }, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const dt = Math.min(delta, 1 / 20);
    group.position.x = damp(group.position.x, flight.target.x, 5, dt);
    group.position.y = damp(group.position.y, flight.target.y, 5, dt);
    group.lookAt(camera.position);

    appear.current = damp(appear.current, 1, 3.5, dt);
    group.scale.setScalar(0.9 + 0.1 * appear.current);
    if (panelMaterial.current) panelMaterial.current.opacity = appear.current;
    if (buttonMaterial.current) buttonMaterial.current.opacity = appear.current;
  });

  return (
    <group ref={groupRef} position={[flight.target.x, flight.target.y, z]}>
      <mesh position={[0, 1.5, 0]}>
        <planeGeometry args={[12, 6]} />
        <meshBasicMaterial ref={panelMaterial} map={panelTexture} transparent opacity={0} />
      </mesh>
      <mesh
        position={[0, -2.5, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          clearFilters();
        }}
      >
        <planeGeometry args={[6, 1.5]} />
        <meshBasicMaterial ref={buttonMaterial} map={buttonTexture} transparent opacity={0} />
      </mesh>
    </group>
  );
}

