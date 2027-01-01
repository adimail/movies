import * as THREE from "three";
import { posterUrl, TEXTURE_WIDTH } from "./posters";

interface PosterEntry {
  texture: THREE.Texture | null;
  ready: boolean;
  refs: number;
  lastUsed: number;
  waiting: Set<(texture: THREE.Texture) => void>;
}

/** Textures nobody is showing are kept for quick revisits, up to this many in total. */
const MAX_CACHED = 110;
const MAX_CONCURRENT_LOADS = 12;
const PREFETCH_CONCURRENCY = 3;
const MAX_TEXTURE_WIDTH = 512;

const cache = new Map<string, PosterEntry>();
const loadQueue: { run: () => Promise<void>; priority: () => number }[] = [];
let activeLoads = 0;

function configure(texture: THREE.Texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  // Mipmaps and anisotropy stop distant posters from shimmering while the camera moves.
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

function createTextFallback(title: string): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 342;
  canvas.height = 513;
  const ctx = canvas.getContext("2d")!;

  const background = ctx.createLinearGradient(0, 0, 342, 513);
  background.addColorStop(0, "#26221c");
  background.addColorStop(1, "#0d0c0b");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 342, 513);
  ctx.strokeStyle = "rgba(215,160,80,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 302, 473);

  ctx.fillStyle = "#ebe8e1";
  ctx.font = "bold 30px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines: string[] = [];
  let line = "";
  for (const word of title.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > 262) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  lines.push(line);

  const startY = 256 - ((lines.length - 1) * 38) / 2;
  lines.forEach((text, i) => ctx.fillText(text, 171, startY + i * 38));

  return configure(new THREE.CanvasTexture(canvas));
}

async function fetchBitmap(url: string, cacheMode: RequestCache): Promise<ImageBitmap> {
  const response = await fetch(url, { mode: "cors", credentials: "omit", cache: cacheMode });
  if (!response.ok) throw new Error(`Poster responded with ${response.status}`);
  const blob = await response.blob();
  const options: ImageBitmapOptions = { imageOrientation: "flipY", premultiplyAlpha: "none" };
  const bitmap = await createImageBitmap(blob, options);
  if (bitmap.width <= MAX_TEXTURE_WIDTH) return bitmap;

  // Hosts without resizing can still hand over huge files; shrink them before they reach the GPU.
  const resized = await createImageBitmap(bitmap, {
    resizeWidth: TEXTURE_WIDTH,
    resizeHeight: Math.round((bitmap.height / bitmap.width) * TEXTURE_WIDTH),
    resizeQuality: "high",
  });
  bitmap.close();
  return resized;
}

async function loadPoster(url: string, title: string): Promise<THREE.Texture> {
  const sized = posterUrl(url, TEXTURE_WIDTH);
  const attempts: [string, RequestCache][] = [
    [sized, "default"],
    // A copy cached by a plain <img> may lack CORS headers, so retry past the HTTP cache.
    [sized, "reload"],
  ];
  if (sized !== url) attempts.push([url, "default"]);

  for (const [source, cacheMode] of attempts) {
    try {
      const texture = new THREE.Texture(await fetchBitmap(source, cacheMode));
      // The bitmap was already flipped while decoding; WebGL cannot flip ImageBitmaps itself.
      texture.flipY = false;
      texture.needsUpdate = true;
      return configure(texture);
    } catch {
      // Try the next source.
    }
  }
  return createTextFallback(title);
}

function pump() {
  while (activeLoads < MAX_CONCURRENT_LOADS && loadQueue.length > 0) {
    // Judged at the last moment, because the camera has usually moved since the request was made.
    let first = 0;
    let best = Infinity;
    loadQueue.forEach(({ priority }, i) => {
      const value = priority();
      if (value < best) {
        best = value;
        first = i;
      }
    });
    const [next] = loadQueue.splice(first, 1);
    activeLoads++;
    next.run().finally(() => {
      activeLoads--;
      pump();
    });
  }
}

function evict() {
  if (cache.size <= MAX_CACHED) return;
  const idle = [...cache].filter(([, e]) => e.refs === 0 && e.ready);
  idle.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  for (const [url, entry] of idle.slice(0, cache.size - MAX_CACHED)) {
    const image = entry.texture?.image;
    entry.texture?.dispose();
    if (image instanceof ImageBitmap) image.close();
    cache.delete(url);
  }
}

/* ---- GPU uploads ------------------------------------------------------------------------- */

const uploadQueue: PosterEntry[] = [];

function deliver(entry: PosterEntry) {
  entry.ready = true;
  entry.waiting.forEach((callback) => callback(entry.texture!));
  entry.waiting.clear();
}

/**
 * Uploads at most `budget` decoded posters. Render loops call this once per frame, so a burst of
 * finished downloads is spread over several frames instead of causing one long one.
 * Returns true while uploads are still waiting.
 */
export function flushTextureUploads(renderer: THREE.WebGLRenderer, budget = 2): boolean {
  for (let i = 0; i < budget && uploadQueue.length > 0; i++) {
    const entry = uploadQueue.shift()!;
    renderer.initTexture(entry.texture!);
    deliver(entry);
  }
  return uploadQueue.length > 0;
}

let onUploadReady: (() => void) | null = null;

/** Lets an on-demand renderer wake up when a poster finished decoding. */
export function setUploadListener(listener: (() => void) | null) {
  onUploadReady = listener;
}

/* ---- Public API -------------------------------------------------------------------------- */

/**
 * Requests a poster texture. The returned function releases it and cancels a pending callback;
 * it must be called exactly once when the poster is no longer displayed.
 */
export function acquirePoster(
  url: string,
  title: string,
  onReady: (texture: THREE.Texture) => void,
  /** Lower loads sooner, e.g. the distance to the viewer. */
  priority: () => number = () => 0
): () => void {
  let entry = cache.get(url);
  if (!entry) {
    const created: PosterEntry = {
      texture: null,
      ready: false,
      refs: 0,
      lastUsed: 0,
      waiting: new Set(),
    };
    entry = created;
    cache.set(url, created);
    loadQueue.push({
      priority,
      run: async () => {
        if (created.refs === 0) {
          // Everyone gave up before the download started.
          cache.delete(url);
          return;
        }
        created.texture = await loadPoster(url, title);
        uploadQueue.push(created);
        onUploadReady?.();
      },
    });
    // Deferred, so a whole wave of cards is queued before the nearest of them is picked.
    queueMicrotask(pump);
  }

  const held = entry;
  held.refs++;
  held.lastUsed = performance.now();
  if (held.ready) onReady(held.texture!);
  else held.waiting.add(onReady);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.refs--;
    held.lastUsed = performance.now();
    held.waiting.delete(onReady);
    evict();
  };
}

let hasPrefetched = false;

/**
 * Warms the HTTP cache with the remaining posters while nothing more urgent is loading, so flying
 * into new territory finds them already downloaded. The whole collection is about 7 MB.
 */
export function prefetchPosters(urls: string[]) {
  const connection = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  if (hasPrefetched || connection?.saveData || /2g/.test(connection?.effectiveType ?? "")) return;
  hasPrefetched = true;

  const remaining = urls.filter((url) => !cache.has(url));
  const work = async () => {
    for (let url = remaining.shift(); url; url = remaining.shift()) {
      while (activeLoads > 0) await new Promise((resolve) => setTimeout(resolve, 250));
      if (cache.has(url)) continue;
      try {
        const response = await fetch(posterUrl(url, TEXTURE_WIDTH), {
          mode: "cors",
          credentials: "omit",
          priority: "low",
        });
        await response.arrayBuffer();
      } catch {
        // It will be retried, with fallbacks, if it is ever shown.
      }
    }
  };
  for (let i = 0; i < PREFETCH_CONCURRENCY; i++) void work();
}

/** Loads a poster and keeps it for the lifetime of the page. */
export function loadTexture(url: string, title: string, onLoad: (t: THREE.Texture) => void) {
  acquirePoster(url, title, onLoad);
}

/** UV scale that crops a texture to `aspect` the way CSS `object-fit: cover` does. */
export function coverScale(texture: THREE.Texture, aspect: number, out: THREE.Vector2) {
  const image = texture.image as { width: number; height: number };
  const imageAspect = image.width / image.height;
  return imageAspect > aspect
    ? out.set(aspect / imageAspect, 1)
    : out.set(1, imageAspect / aspect);
}
