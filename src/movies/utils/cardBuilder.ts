import * as THREE from "three";
import type { CardEntry, CardUniforms, SpatialMovie } from "../types";
import { FOG_FAR } from "../constants";
import { flight } from "../flight";
import { acquirePoster, coverScale } from "./textureUtils";

export const CARD_WIDTH = 4.2;
export const CARD_HEIGHT = 6.2;
const POSTER_ASPECT = 2 / 3;

/** Room around a card for its soft edge, or for the glow and embers of a favourite. */
const PADDING_REGULAR = 0.1;
const PADDING_FAVORITE = 1.7;

const geometryFor = (padding: number) =>
  new THREE.PlaneGeometry(CARD_WIDTH + padding * 2, CARD_HEIGHT + padding * 2);

const regularGeometry = geometryFor(PADDING_REGULAR);
const favoriteGeometry = geometryFor(PADDING_FAVORITE);

/** One clock shared by every card material. */
export const cardTime: THREE.IUniform<number> = { value: 0 };

const vertexShader = /* glsl */ `
  varying vec2 vPos;
  varying vec3 vWorld;
  varying vec3 vNormalW;

  void main() {
    vPos = position.xy;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uCover;
  uniform float uReveal;
  uniform float uHover;
  uniform float uOpacity;
  uniform float uFavorite;
  uniform float uSeed;
  uniform float uTime;

  varying vec2 vPos;
  varying vec3 vWorld;
  varying vec3 vNormalW;

  const vec2 HALF_SIZE = vec2(${(CARD_WIDTH / 2).toFixed(2)}, ${(CARD_HEIGHT / 2).toFixed(2)});
  const float RADIUS = 0.17;
  const float FRAME = 0.1;
  const vec3 INK = vec3(0.0016, 0.0016, 0.0018);
  const vec3 GOLD = vec3(0.913, 0.342, 0.0032);
  const vec3 GLOW = vec3(0.96, 0.6, 0.1);

  float roundedRect(vec2 p, vec2 halfSize, float radius) {
    vec2 q = abs(p) - halfSize + radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  }

  float hash(float n) { return fract(sin(n * 127.1 + uSeed) * 43758.5453); }

  void main() {
    float edge = roundedRect(vPos, HALF_SIZE, RADIUS);
    float aa = max(fwidth(edge), 1e-4);
    float shape = 1.0 - smoothstep(-aa, aa, edge);

    vec3 toCamera = cameraPosition - vWorld;
    float dist = length(toCamera);
    vec3 view = toCamera / dist;

    // Far cards sink into the dark; cards about to hit the lens dissolve instead of being clipped.
    float air = 1.0 - smoothstep(18.0, 98.0, dist);
    float fade = uOpacity * smoothstep(1.5, 5.5, dist) * (1.0 - smoothstep(88.0, ${FOG_FAR.toFixed(1)}, dist));

    // Poster
    vec2 uv = vPos / ((HALF_SIZE - FRAME) * 2.0) * uCover + 0.5;
    vec3 blank = mix(vec3(0.006), vec3(0.02), 0.5 + 0.5 * sin(uTime * 1.6 + uSeed + vPos.y * 0.5));
    vec3 poster = mix(blank, texture2D(uMap, uv).rgb, uReveal);

    // Glossy stock: a broad sheen that slides across as the card or the camera turns.
    vec3 lightDir = normalize(vec3(0.35, 0.75, 0.9));
    vec3 halfway = normalize(lightDir + view);
    float facing = max(dot(normalize(vNormalW), halfway), 0.0);
    float gloss = pow(facing, 46.0) * (0.05 + 0.22 * uHover);
    float shade = 0.9 + 0.1 * smoothstep(-3.1, 2.4, vPos.y);
    poster = poster * shade + gloss;

    // Frame, with a fine dark seam where the print meets it
    float inner = roundedRect(vPos, HALF_SIZE - FRAME, RADIUS - 0.07);
    float frame = smoothstep(-aa, aa, inner);
    float seam = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.05 + aa, abs(inner)));
    float bevel = 0.82 + 0.18 * smoothstep(-HALF_SIZE.y, HALF_SIZE.y, vPos.y);
    vec3 frameColor = mix(vec3(0.72), GOLD, uFavorite) * bevel * (1.0 + 0.35 * uHover);
    // Cards still waiting for their artwork stay in the background.
    frameColor *= mix(0.16, 1.0, uReveal);
    vec3 color = mix(poster, frameColor, frame) * seam;
    color = mix(INK, color, air);

    float alpha = shape * fade;
    vec3 glow = vec3(0.0);

    if (uFavorite > 0.5 && edge > -aa) {
      float outside = max(edge, 0.0);
      // Worked out in display space: in linear light the faint outer rim would still be visible
      // and end in a hard line at the edge of the plane.
      float reach = 1.0 - smoothstep(0.0, 1.6, outside);
      float breathe = 0.85 + 0.15 * sin(uTime * 0.9 + uSeed);
      glow = GLOW * exp(-outside * 1.9) * (0.42 + 0.3 * uHover) * breathe * reach;

      // Embers: one per angular sector, so the cost stays flat however many there are.
      float angle = atan(vPos.y, vPos.x) + uTime * 0.05;
      float sector = floor(angle / 0.26);
      float h = hash(sector);
      float h2 = hash(sector + 51.0);
      float across = (angle - (sector + 0.25 + 0.5 * h2) * 0.26) * length(vPos);
      float away = outside - (0.15 + 1.1 * fract(h + uTime * (0.02 + 0.03 * h2)));
      float ember = smoothstep(0.07, 0.0, length(vec2(across, away)));
      glow += GLOW * ember * max(0.0, 0.45 + 0.55 * sin(uTime * (0.7 + h) + h * 40.0)) * reach;
      glow *= (1.0 - shape) * air * fade * mix(0.3, 1.0, uReveal);
    }

    if (alpha + glow.r < 0.003) discard;

    // Premultiplied output: cards blend normally while the glow adds light.
    gl_FragColor = vec4(linearToOutputTexel(vec4(color, 1.0)).rgb * alpha + glow, alpha);
  }
`;

const blankTexture = (() => {
  const texture = new THREE.DataTexture(new Uint8Array([12, 12, 13, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
})();

function createMesh() {
  const uniforms: CardUniforms = {
    uMap: { value: blankTexture },
    uCover: { value: new THREE.Vector2(1, 1) },
    uReveal: { value: 0 },
    uHover: { value: 0 },
    uOpacity: { value: 0 },
    uFavorite: { value: 0 },
    uSeed: { value: 0 },
    uTime: cardTime,
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  return { mesh: new THREE.Mesh(regularGeometry, material), uniforms };
}

/** Retired cards, reused so that flying allocates next to nothing. */
const pool: ReturnType<typeof createMesh>[] = [];

/** Puts a movie's poster on a card, replacing whatever it showed before. */
export function setCardMovie(entry: CardEntry, movie: SpatialMovie) {
  entry.releasePoster?.();
  entry.movie = movie;
  entry.posterReady = false;
  entry.mesh.geometry = movie.favorite ? favoriteGeometry : regularGeometry;
  entry.uniforms.uFavorite.value = movie.favorite ? 1 : 0;
  entry.uniforms.uMap.value = blankTexture;
  entry.uniforms.uReveal.value = 0;
  entry.releasePoster = acquirePoster(
    movie.posterUrl,
    movie.title,
    (texture) => {
      entry.uniforms.uMap.value = texture;
      coverScale(texture, POSTER_ASPECT, entry.uniforms.uCover.value);
      entry.posterReady = true;
    },
    () => {
      const ahead = flight.position.z - entry.worldZ;
      return ahead > 0 ? ahead : 1000;
    }
  );
}

type CardPlacement = Pick<
  CardEntry,
  "instanceId" | "tunnelCenterX" | "tunnelCenterY" | "jitterX" | "jitterY" | "worldZ" | "seed"
>;

export function createCard(movie: SpatialMovie, placement: CardPlacement): CardEntry {
  const { mesh, uniforms } = pool.pop() ?? createMesh();
  uniforms.uOpacity.value = 0;
  uniforms.uHover.value = 0;
  uniforms.uSeed.value = placement.seed % 628;

  const entry: CardEntry = {
    ...placement,
    movie,
    mesh,
    uniforms,
    releasePoster: null,
    posterReady: false,
    restX: placement.tunnelCenterX,
    restY: placement.tunnelCenterY,
    restZ: placement.worldZ,
    appear: 0,
    hover: 0,
    tiltX: 0,
    tiltY: 0,
    flipTo: null,
    flip: 0,
    flipDelay: 0,
    leaving: false,
  };
  setCardMovie(entry, movie);
  return entry;
}

export function disposeCard(entry: CardEntry) {
  entry.releasePoster?.();
  entry.releasePoster = null;
  entry.uniforms.uMap.value = blankTexture;
  entry.mesh.removeFromParent();
  pool.push({ mesh: entry.mesh, uniforms: entry.uniforms });
}

/** Frees the pooled materials once the scene is gone. */
export function drainCardPool() {
  for (const { mesh } of pool) mesh.material.dispose();
  pool.length = 0;
}

/** Whether a hit on the (padded) plane actually landed on the card itself. */
export function isOnCard(hit: THREE.Intersection, entry: CardEntry) {
  if (!hit.uv) return false;
  const { width, height } = entry.mesh.geometry.parameters;
  return (
    Math.abs(hit.uv.x - 0.5) * width <= CARD_WIDTH / 2 &&
    Math.abs(hit.uv.y - 0.5) * height <= CARD_HEIGHT / 2
  );
}
