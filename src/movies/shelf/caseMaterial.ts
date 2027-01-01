import * as THREE from "three";

export const CASE_HEIGHT = 4.4;
export const CASE_DEPTH = 2.95;
export const SPINE_WIDTH = 128;
export const SPINE_HEIGHT = 896;
const MAX_LETTERING = 52;

export interface CaseUniforms {
  uCover: THREE.IUniform<THREE.Texture | null>;
  uCoverScale: THREE.IUniform<THREE.Vector2>;
  uReveal: THREE.IUniform<number>;
  uSpine: THREE.IUniform<THREE.Texture | null>;
  uInk: THREE.IUniform<THREE.Color>;
  uBase: THREE.IUniform<THREE.Color>;
  uSize: THREE.IUniform<THREE.Vector3>;
}

const INK = new THREE.Color("#f1ece2");
const INK_FAVORITE = new THREE.Color("#ffc058");
const BASE = new THREE.Color("#1a1a1e");
const BASE_FAVORITE = new THREE.Color("#2b1d0a");

export const blankTexture = (() => {
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
})();

/**
 * One material draws the whole case: the poster on the cover, the same artwork wrapped around the
 * spine the way printed sleeves are, and plain plastic on the edges. Six materials per case would
 * mean six draw calls per case.
 */
export function createCaseMaterial(size: THREE.Vector3, favorite: boolean) {
  const uniforms: CaseUniforms = {
    uCover: { value: blankTexture },
    uCoverScale: { value: new THREE.Vector2(1, 1) },
    uReveal: { value: 0 },
    uSpine: { value: blankTexture },
    uInk: { value: favorite ? INK_FAVORITE : INK },
    uBase: { value: favorite ? BASE_FAVORITE : BASE },
    uSize: { value: size },
  };

  const material = new THREE.MeshStandardMaterial({
    roughness: 0.34,
    metalness: 0,
    envMapIntensity: 0.55,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCase;\nvarying vec3 vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCase = position;\nvFace = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vCase;
        varying vec3 vFace;
        uniform sampler2D uCover;
        uniform sampler2D uSpine;
        uniform vec2 uCoverScale;
        uniform float uReveal;
        uniform vec3 uInk;
        uniform vec3 uBase;
        uniform vec3 uSize;`
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec2 coverUv = vec2(0.5 - vCase.z / uSize.z, vCase.y / uSize.y + 0.5);
        vec2 spineUv = vec2(vCase.x / uSize.x + 0.5, vCase.y / uSize.y + 0.5);
        vec3 cover = texture2D(uCover, (coverUv - 0.5) * uCoverScale + 0.5).rgb;
        vec4 lettering = texture2D(uSpine, spineUv);

        // A few mip levels down, a thin strip of the poster turns into its colours.
        vec2 wrapUv = vec2(0.05 + spineUv.x * 0.1, spineUv.y);
        vec3 wrap = textureLod(uCover, (wrapUv - 0.5) * uCoverScale + 0.5, 4.5).rgb;
        float luma = dot(wrap, vec3(0.2126, 0.7152, 0.0722));
        // Pale artwork is pulled down so the lettering always stands clear of it.
        wrap = mix(vec3(luma), wrap, 1.25) * (0.5 / (0.55 + 2.4 * luma)) + 0.004;

        vec3 spine = mix(uBase, max(wrap, 0.0), uReveal * 0.92);
        spine = mix(spine, uInk, lettering.r);
        vec3 front = mix(uBase, cover, uReveal);
        vec3 back = mix(uBase, max(wrap, 0.0) * 0.5, uReveal);

        vec3 surface = uBase * 0.55;
        surface = mix(surface, spine, smoothstep(0.45, 0.75, vFace.z));
        surface = mix(surface, front, smoothstep(0.45, 0.75, vFace.x));
        surface = mix(surface, back, smoothstep(0.45, 0.75, -vFace.x));
        diffuseColor.rgb *= surface;`
      );
  };
  material.customProgramCacheKey = () => "movie-case";

  return { material, uniforms };
}

/* ---- Spine lettering --------------------------------------------------------------------- */

let spineCanvas: HTMLCanvasElement | null = null;

/**
 * Renders a title into the shared canvas and uploads it straight away. Only one channel is kept,
 * because the colour comes from the shader: a quarter of the memory of an RGBA texture.
 */
export function createSpineTexture(
  renderer: THREE.WebGLRenderer,
  title: string,
  favorite: boolean
): THREE.Texture {
  spineCanvas ??= Object.assign(document.createElement("canvas"), {
    width: SPINE_WIDTH,
    height: SPINE_HEIGHT,
  });
  const ctx = spineCanvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, SPINE_WIDTH, SPINE_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (favorite) {
    ctx.font = "40px Georgia, serif";
    ctx.fillText("★", SPINE_WIDTH / 2, 58);
  }

  const room = SPINE_HEIGHT - (favorite ? 230 : 120);
  const text = title.toUpperCase();
  ctx.letterSpacing = "2px";
  ctx.font = `600 ${MAX_LETTERING}px Georgia, serif`;
  const fit = (room / ctx.measureText(text).width) * MAX_LETTERING;
  ctx.font = `600 ${Math.max(24, Math.min(MAX_LETTERING, Math.floor(fit)))}px Georgia, serif`;

  ctx.translate(SPINE_WIDTH / 2 + 2, SPINE_HEIGHT / 2 + (favorite ? 26 : 0));
  ctx.rotate(Math.PI / 2);
  ctx.fillText(text, 0, 0, room);

  const texture = new THREE.Texture(spineCanvas);
  texture.format = THREE.RedFormat;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  renderer.initTexture(texture);
  return texture;
}

/* ---- Shelf board ------------------------------------------------------------------------- */

/** Procedural walnut: long, slightly wandering grain with the odd darker band. */
export function createWoodTexture(): THREE.Texture {
  const width = 1024;
  const height = 256;
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4a3120";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * height;
    const drift = (Math.random() - 0.5) * 10;
    const dark = Math.random() > 0.4;
    ctx.strokeStyle = dark
      ? `rgba(22, 11, 5, ${0.05 + Math.random() * 0.25})`
      : `rgba(150, 102, 62, ${0.03 + Math.random() * 0.12})`;
    ctx.lineWidth = 0.5 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    // Starts and ends at the same height, so the texture tiles along the board.
    ctx.bezierCurveTo(width * 0.3, y + drift, width * 0.7, y - drift, width, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
