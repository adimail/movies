import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { flight } from "../flight";
import { useMovieStore } from "../store";

const STAR_COUNT = 900;
/** Stars live in a box that wraps around the camera, so a fixed set covers infinite space. */
const BOX = new THREE.Vector3(150, 110, 150);

const starVertex = /* glsl */ `
  uniform vec3 uCamera;
  uniform vec3 uBox;
  uniform vec3 uStreak;
  uniform vec2 uViewport;
  uniform float uPixelRatio;
  attribute vec3 aStar;
  attribute float aSize;
  varying vec2 vAlong;
  varying float vLength;
  varying float vAlpha;

  void main() {
    // Camera-relative and wrapped, which also keeps precision after flying a long way.
    vec3 local = mod(aStar * uBox - uCamera, uBox) - uBox * 0.5;
    mat3 turn = mat3(viewMatrix);
    vec3 headView = turn * local;
    vec3 tailView = turn * (local - uStreak);
    headView.z = min(headView.z, -0.6);
    tailView.z = min(tailView.z, -0.6);
    vec4 head = projectionMatrix * vec4(headView, 1.0);
    vec4 tail = projectionMatrix * vec4(tailView, 1.0);

    vec2 headPx = head.xy / head.w * uViewport * 0.5;
    vec2 tailPx = tail.xy / tail.w * uViewport * 0.5;
    vec2 span = headPx - tailPx;
    float len = length(span);
    vec2 dir = len > 0.001 ? span / len : vec2(1.0, 0.0);
    float radius = clamp(aSize * 46.0 / -headView.z, 0.7, 2.2) * uPixelRatio;

    float t = uv.x;
    vec2 px = mix(tailPx - dir * radius, headPx + dir * radius, t)
            + vec2(-dir.y, dir.x) * (uv.y - 0.5) * 2.0 * radius;
    vAlong = vec2(t * (len + 2.0 * radius) - radius, (uv.y - 0.5) * 2.0 * radius) / radius;
    vLength = len / radius;

    float depth = -headView.z;
    vAlpha = smoothstep(75.0, 35.0, depth) * smoothstep(1.0, 9.0, depth) * mix(1.0, 0.55, min(1.0, len / 160.0));
    gl_Position = vec4(px / (uViewport * 0.5), 0.0, 1.0);
  }
`;

const starFragment = /* glsl */ `
  varying vec2 vAlong;
  varying float vLength;
  varying float vAlpha;
  void main() {
    float d = length(vec2(vAlong.x - clamp(vAlong.x, 0.0, vLength), vAlong.y));
    float tail = vLength > 1.0 ? clamp(vAlong.x / vLength, 0.15, 1.0) : 1.0;
    float a = smoothstep(1.0, 0.2, d) * tail * vAlpha * 0.6;
    gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * a, 0.0);
  }
`;

const skyVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

/** A barely-there tint that leans towards the mood being steered to. Opposite poles, four moods. */
const skyFragment = /* glsl */ `
  uniform vec2 uSteer;
  uniform float uWarp;
  uniform float uAspect;
  varying vec2 vUv;

  float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    const vec3 FANTASY = vec3(0.10, 0.09, 0.24);
    const vec3 REALITY = vec3(0.16, 0.10, 0.06);
    const vec3 LIGHT = vec3(0.19, 0.14, 0.06);
    const vec3 DARK = vec3(0.15, 0.03, 0.05);
    vec2 p = vUv * vec2(uAspect, 1.0);

    vec3 color = vec3(0.0195);
    color += FANTASY * max(uSteer.x, 0.0) * exp(-2.2 * length(p - vec2(uAspect, 0.0)));
    color += REALITY * max(-uSteer.x, 0.0) * exp(-2.2 * length(p + vec2(uAspect, 0.0)));
    color += LIGHT * max(uSteer.y, 0.0) * exp(-2.4 * length(p - vec2(0.0, 1.1)));
    color += DARK * max(-uSteer.y, 0.0) * exp(-2.4 * length(p + vec2(0.0, 1.1)));
    color += vec3(0.10, 0.085, 0.06) * uWarp * exp(-3.0 * length(p - uSteer * 0.25));

    // Without dither these gradients would band visibly on an 8-bit display.
    color += (noise(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(color, 1.0);
  }
`;

export function Atmosphere() {
  const gl = useThree((s) => s.gl);

  const { stars, sky } = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const starGeometry = new THREE.InstancedBufferGeometry();
    starGeometry.index = quad.index;
    starGeometry.setAttribute("position", quad.attributes.position);
    starGeometry.setAttribute("uv", quad.attributes.uv);
    const offsets = new Float32Array(STAR_COUNT * 3).map(() => Math.random());
    const sizes = new Float32Array(STAR_COUNT).map(() => 0.35 + Math.random() ** 3);
    starGeometry.setAttribute("aStar", new THREE.InstancedBufferAttribute(offsets, 3));
    starGeometry.setAttribute("aSize", new THREE.InstancedBufferAttribute(sizes, 1));
    starGeometry.instanceCount = STAR_COUNT;

    const starMesh = new THREE.Mesh(
      starGeometry,
      new THREE.ShaderMaterial({
        vertexShader: starVertex,
        fragmentShader: starFragment,
        uniforms: {
          uCamera: { value: new THREE.Vector3() },
          uBox: { value: BOX },
          uStreak: { value: new THREE.Vector3() },
          uViewport: { value: new THREE.Vector2(1, 1) },
          uPixelRatio: { value: 1 },
        },
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    starMesh.frustumCulled = false;
    starMesh.renderOrder = -1;
    starMesh.raycast = () => {};

    const skyGeometry = new THREE.BufferGeometry();
    skyGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
    );
    const skyMesh = new THREE.Mesh(
      skyGeometry,
      new THREE.ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        uniforms: {
          uSteer: { value: new THREE.Vector2() },
          uWarp: { value: 0 },
          uAspect: { value: 1 },
        },
        depthTest: false,
        depthWrite: false,
      })
    );
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -2;
    skyMesh.raycast = () => {};

    return { stars: starMesh, sky: skyMesh };
  }, []);

  useEffect(
    () => () => {
      for (const mesh of [stars, sky]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
    [stars, sky]
  );

  useFrame(({ camera, size }) => {
    const still = useMovieStore.getState().settings.reduceMotion;
    const s = stars.material.uniforms;
    s.uCamera.value.copy(camera.position);
    const { velocity, warp } = flight;
    // Exposure time of the streak grows with speed: points at rest, lines at full tilt.
    const exposure = still ? 0 : 0.012 + 0.05 * warp;
    s.uStreak.value.set(velocity.x, velocity.y, velocity.z).multiplyScalar(-exposure);
    gl.getDrawingBufferSize(s.uViewport.value);
    s.uPixelRatio.value = gl.getPixelRatio();

    const k = sky.material.uniforms;
    k.uSteer.value.set(flight.steer.x, flight.steer.y);
    k.uWarp.value = still ? 0 : warp;
    k.uAspect.value = size.width / size.height;
  });

  return (
    <>
      <primitive object={sky} />
      <primitive object={stars} />
    </>
  );
}
