import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp, damp } from "../flight";
import type { SpatialMovie } from "../types";
import {
  acquirePoster,
  coverScale,
  flushTextureUploads,
  setUploadListener,
} from "../utils/textureUtils";
import type { ScreenRect } from "../utils/transitionOrigin";
import {
  blankTexture,
  CASE_DEPTH,
  CASE_HEIGHT,
  createCaseMaterial,
  createSpineTexture,
  createWoodTexture,
  type CaseUniforms,
} from "./caseMaterial";

const THICKNESS = 0.62;
const THICKNESS_FAVORITE = 0.72;
const GAP = 0.035;
const BOARD_Y = -CASE_HEIGHT / 2;
const CAMERA_Z = 16;
const CAMERA_Y = 0.75;
/** An open case is held out in front, far enough that its corner clears the row while turning. */
const OPEN_Z = 3.15;
/** How far the row parts on either side of an open case. */
const OPEN_PART = 0.5;
const COVER_ASPECT = CASE_DEPTH / CASE_HEIGHT;
const TAP_SLOP = 6;
const FLING_FRICTION = 3.2;
const EPSILON = 0.0004;
/** Where the first and last case come to rest, as a share of the half width of the view. */
const EDGE_INSET = 0.9;

type CaseMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

interface MovieCase {
  movie: SpatialMovie;
  thickness: number;
  /** Seat on the board, and where the case currently is on its way there. */
  seatX: number;
  x: number;
  /** Small imperfections that keep the row from looking machine-made. */
  height: number;
  inset: number;

  open: number;
  hover: number;
  /** 1 = held above the frame, 0 = standing on the board. */
  lift: number;
  delay: number;
  leaving: boolean;

  /** Created when the case first comes into view. */
  mesh: CaseMesh | null;
  uniforms: CaseUniforms | null;
  spine: THREE.Texture | null;
  release: (() => void) | null;
  posterReady: boolean;
  isHidden: boolean;
}

interface ShelfCallbacks {
  onSelect: (movie: SpatialMovie | null) => void;
  onOpen: (movie: SpatialMovie) => void;
}

const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

const hash = (text: string) => {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 1000;
};

/**
 * The shelf lives for as long as its view does. Filtering reshuffles the same cases, and frames are
 * only rendered while something is actually moving.
 */
export class ShelfScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 1, 60);
  private raycaster = new THREE.Raycaster();
  private geometry: { regular: THREE.BufferGeometry; favorite: THREE.BufferGeometry };
  private size = {
    regular: new THREE.Vector3(THICKNESS, CASE_HEIGHT, CASE_DEPTH),
    favorite: new THREE.Vector3(THICKNESS_FAVORITE, CASE_HEIGHT, CASE_DEPTH),
  };
  private disposables: { dispose: () => void }[] = [];

  private cases: MovieCase[] = [];
  private leaving: MovieCase[] = [];
  private byMesh = new Map<THREE.Object3D, MovieCase>();
  private selected: MovieCase | null = null;
  private hovered: MovieCase | null = null;

  private scroll = 0;
  private scrollTarget = 0;
  private fling = 0;
  private halfWidth = 10;
  private pointer = { x: 0, y: 0, inside: false };
  private look = { x: 0, y: 0 };
  private drag = { active: false, decided: false, moved: 0, lastX: 0, lastY: 0, lastTime: 0 };

  private frame = 0;
  private lastTime = 0;
  private abort = new AbortController();
  private observer: ResizeObserver;

  constructor(
    private stage: HTMLElement,
    private canvas: HTMLCanvasElement,
    private callbacks: ShelfCallbacks,
    private reduceMotion: boolean
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.geometry = {
      regular: new RoundedBoxGeometry(THICKNESS, CASE_HEIGHT, CASE_DEPTH, 3, 0.045),
      favorite: new RoundedBoxGeometry(THICKNESS_FAVORITE, CASE_HEIGHT, CASE_DEPTH, 3, 0.045),
    };
    this.disposables.push(this.geometry.regular, this.geometry.favorite);
    this.buildRoom();
    this.listen();

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(stage);
    this.resize();
    setUploadListener(() => this.invalidate());
  }

  /* ---- Contents -------------------------------------------------------------------------- */

  setMovies(movies: SpatialMovie[]) {
    const isFirst = this.cases.length === 0 && this.leaving.length === 0;
    const existing = new Map(this.cases.map((item) => [item.movie.id, item]));
    const anchor = this.selected;

    let cursor = 0;
    const next = movies.map((movie) => {
      const thickness = movie.favorite ? THICKNESS_FAVORITE : THICKNESS;
      const seatX = cursor + thickness / 2;
      cursor += thickness + GAP;
      const known = existing.get(movie.id);
      if (known) {
        existing.delete(movie.id);
        known.movie = movie;
        known.seatX = seatX;
        return known;
      }
      return this.createCase(movie, thickness, seatX);
    });
    this.cases = next;

    const stillSelected = anchor && next.includes(anchor);
    if (anchor && !stillSelected) this.select(null);
    const centre = stillSelected ? anchor.seatX : 0;
    this.scrollTarget = this.clampScroll(stillSelected ? centre : this.halfWidth * EDGE_INSET);
    this.fling = 0;
    if (isFirst) this.scroll = this.scrollTarget;

    // New cases drop onto the board one after another; removed ones are lifted away.
    for (const item of next) {
      if (item.lift === 0 || item.mesh) continue;
      const offset = Math.abs(item.seatX - this.scrollTarget);
      if (this.reduceMotion || offset > this.halfWidth + 2) item.lift = 0;
      else item.delay = (isFirst ? 0.15 : 0.1) + (item.seatX - this.scrollTarget + this.halfWidth) * 0.022;
    }
    for (const gone of existing.values()) {
      if (gone.mesh?.visible && !this.reduceMotion) {
        gone.leaving = true;
        gone.delay = Math.random() * 0.12;
        this.leaving.push(gone);
      } else {
        this.destroyCase(gone);
      }
    }
    this.invalidate();
  }

  private createCase(movie: SpatialMovie, thickness: number, seatX: number): MovieCase {
    const noise = hash(movie.id);
    return {
      movie,
      thickness,
      seatX,
      x: seatX,
      height: 1 - noise * 0.018,
      inset: (hash(`${movie.id}z`) - 0.5) * 0.09,
      open: 0,
      hover: 0,
      lift: 1,
      delay: 0,
      leaving: false,
      mesh: null,
      uniforms: null,
      spine: null,
      release: null,
      posterReady: false,
      isHidden: false,
    };
  }

  private ensureMesh(item: MovieCase): CaseMesh {
    if (!item.mesh) {
      const kind = item.movie.favorite ? "favorite" : "regular";
      const { material, uniforms } = createCaseMaterial(this.size[kind], item.movie.favorite);
      item.spine = createSpineTexture(this.renderer, item.movie.title, item.movie.favorite);
      uniforms.uSpine.value = item.spine;
      item.uniforms = uniforms;
      item.mesh = new THREE.Mesh(this.geometry[kind], material);
      item.mesh.castShadow = item.mesh.receiveShadow = true;
      this.byMesh.set(item.mesh, item);
      this.scene.add(item.mesh);
    }
    if (!item.release) {
      const uniforms = item.uniforms!;
      item.release = acquirePoster(
        item.movie.posterUrl,
        item.movie.title,
        (texture) => {
          uniforms.uCover.value = texture;
          coverScale(texture, COVER_ASPECT, uniforms.uCoverScale.value);
          item.posterReady = true;
          this.invalidate();
        },
        () => Math.abs(item.seatX - this.scroll)
      );
    }
    return item.mesh;
  }

  /** Lets go of the poster once a case is out of view; the shared cache decides what to keep. */
  private retire(item: MovieCase) {
    if (!item.mesh?.visible) return;
    item.mesh.visible = false;
    item.release?.();
    item.release = null;
    item.posterReady = false;
    item.uniforms!.uCover.value = blankTexture;
    item.uniforms!.uReveal.value = 0;
  }

  private destroyCase(item: MovieCase) {
    item.release?.();
    item.release = null;
    item.spine?.dispose();
    if (item.mesh) {
      this.byMesh.delete(item.mesh);
      this.scene.remove(item.mesh);
      item.mesh.material.dispose();
      item.mesh = null;
    }
  }

  /* ---- Selection ------------------------------------------------------------------------- */

  get selectedMovie() {
    return this.selected?.movie ?? null;
  }

  selectMovie(movieId: string) {
    const item = this.cases.find((candidate) => candidate.movie.id === movieId);
    if (item) this.select(item);
    return !!item;
  }

  clearSelection() {
    this.select(null);
  }

  /** Moves to the neighbour of the open case, or opens the one in the middle. */
  step(by: number) {
    if (this.cases.length === 0) return;
    const current = this.selected
      ? this.cases.indexOf(this.selected) + by
      : this.cases.findIndex((item) => item.seatX >= this.scroll);
    const index = clamp(current === -1 ? 0 : current, 0, this.cases.length - 1);
    this.select(this.cases[index]);
  }

  private select(item: MovieCase | null) {
    if (item) {
      this.scrollTarget = this.clampScroll(item.seatX, true);
      this.fling = 0;
    }
    if (item === this.selected) return this.invalidate();
    this.selected = item;
    this.callbacks.onSelect(item?.movie ?? null);
    this.invalidate();
  }

  /* ---- Shared-element transition --------------------------------------------------------- */

  rect(movieId: string): ScreenRect | null {
    const item = this.selected;
    if (!item?.mesh || item.movie.id !== movieId || item.open < 0.9) return null;
    const bounds = this.canvas.getBoundingClientRect();
    item.mesh.updateMatrixWorld();
    const corner = new THREE.Vector3();
    const xs: number[] = [];
    const ys: number[] = [];
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        corner.set(item.thickness / 2, y * CASE_HEIGHT, z * CASE_DEPTH);
        corner.applyMatrix4(item.mesh.matrixWorld).project(this.camera);
        xs.push(bounds.left + ((corner.x + 1) / 2) * bounds.width);
        ys.push(bounds.top + ((1 - corner.y) / 2) * bounds.height);
      }
    }
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  setLifted(movieId: string, lifted: boolean) {
    const item = this.cases.find((candidate) => candidate.movie.id === movieId);
    if (!item) return;
    item.isHidden = lifted;
    this.invalidate();
  }

  /* ---- Input ----------------------------------------------------------------------------- */

  private listen() {
    const { canvas } = this;
    const { signal } = this.abort;

    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0) return;
        const isTouch = e.pointerType === "touch";
        this.drag = {
          active: true,
          // A mouse always drags the shelf; a finger might be about to scroll the page.
          decided: !isTouch,
          moved: 0,
          lastX: e.clientX,
          lastY: e.clientY,
          lastTime: e.timeStamp,
        };
        this.fling = 0;
        this.scrollTarget = this.scroll;
        canvas.setPointerCapture(e.pointerId);
      },
      { signal }
    );

    canvas.addEventListener(
      "pointermove",
      (e) => {
        this.trackPointer(e);
        const { drag } = this;
        if (!drag.active) {
          this.setHovered(e.pointerType === "touch" ? null : this.pick(e.clientX, e.clientY));
          this.invalidate();
          return;
        }
        const dx = e.clientX - drag.lastX;
        const dy = e.clientY - drag.lastY;
        drag.moved += Math.abs(dx);
        if (!drag.decided) {
          if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
          if (Math.abs(dy) > Math.abs(dx)) {
            drag.active = false;
            return;
          }
          drag.decided = true;
        }
        if (drag.moved > TAP_SLOP) {
          this.stage.setAttribute("data-dragging", "");
          this.setHovered(null);
        }

        const sensitivity = e.pointerType === "touch" ? 1.35 : 1;
        const travelled = -(dx / canvas.clientWidth) * this.halfWidth * 2 * sensitivity;
        const elapsed = Math.max(1, e.timeStamp - drag.lastTime) / 1000;
        this.fling = damp(this.fling, travelled / elapsed, 30, elapsed);
        // Past either end the shelf gives way less and less, like pulling on rubber.
        const over = this.overscroll(this.scrollTarget);
        this.scrollTarget += travelled / (1 + Math.abs(over) * 1.2);
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        drag.lastTime = e.timeStamp;
        this.invalidate();
      },
      { signal }
    );

    const release = (e: PointerEvent, isTap: boolean) => {
      const { drag } = this;
      if (!drag.active) return;
      drag.active = false;
      this.stage.removeAttribute("data-dragging");
      if (e.timeStamp - drag.lastTime > 90) this.fling = 0;
      if (isTap && drag.moved <= TAP_SLOP) {
        this.fling = 0;
        const hit = this.pick(e.clientX, e.clientY);
        if (hit && hit === this.selected) this.callbacks.onOpen(hit.movie);
        else this.select(hit);
      }
      this.invalidate();
    };
    canvas.addEventListener("pointerup", (e) => release(e, true), { signal });
    canvas.addEventListener("pointercancel", (e) => release(e, false), { signal });
    canvas.addEventListener(
      "pointerleave",
      () => {
        this.pointer.inside = false;
        this.setHovered(null);
        this.invalidate();
      },
      { signal }
    );

    canvas.addEventListener(
      "wheel",
      (e) => {
        const isVertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
        // Once the page has been scrolled down, a vertical wheel keeps scrolling the page.
        const page = this.stage.closest<HTMLElement>("[data-shelf-page]");
        if (isVertical && page && page.scrollTop > 4) return;
        e.preventDefault();
        const pixels = (isVertical ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 18 : 1);
        this.fling = 0;
        this.scrollTarget = this.clampScroll(
          this.scrollTarget + (pixels / canvas.clientWidth) * this.halfWidth * 2 * 1.3
        );
        this.invalidate();
      },
      { signal, passive: false }
    );

    canvas.addEventListener("webglcontextrestored", () => this.repaintSpines(), { signal });
  }

  private trackPointer(e: PointerEvent) {
    const bounds = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - bounds.left) / bounds.width) * 2 - 1;
    this.pointer.y = 1 - ((e.clientY - bounds.top) / bounds.height) * 2;
    this.pointer.inside = e.pointerType !== "touch";
  }

  private setHovered(item: MovieCase | null) {
    if (item === this.hovered) return;
    this.hovered = item;
    this.stage.toggleAttribute("data-hover", item !== null);
  }

  private pick(clientX: number, clientY: number): MovieCase | null {
    const bounds = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((clientY - bounds.top) / bounds.height) * 2
      ),
      this.camera
    );
    const visible = [...this.byMesh.keys()].filter((mesh) => mesh.visible);
    const hit = this.raycaster.intersectObjects(visible, false)[0];
    const item = hit ? this.byMesh.get(hit.object)! : null;
    return item?.leaving ? null : item;
  }

  /* ---- Scrolling ------------------------------------------------------------------------- */

  private get range(): [number, number] {
    const last = this.cases[this.cases.length - 1];
    if (!last) return [0, 0];
    const width = last.seatX + last.thickness / 2;
    const margin = this.halfWidth * EDGE_INSET;
    // A row that fits on screen simply sits in the middle.
    return width <= margin * 2 ? [width / 2, width / 2] : [margin, width - margin];
  }

  /** `reach` allows the outermost cases to come to the centre when they are opened. */
  private clampScroll(value: number, reach = false): number {
    const [min, max] = this.range;
    if (!reach) return clamp(value, min, max);
    const last = this.cases[this.cases.length - 1];
    return clamp(value, Math.min(min, this.cases[0].seatX), Math.max(max, last.seatX));
  }

  private overscroll(value: number): number {
    const [min, max] = this.range;
    return value < min ? value - min : value > max ? value - max : 0;
  }

  /* ---- Rendering ------------------------------------------------------------------------- */

  /** Asks for a frame. The loop keeps itself alive for as long as anything is still moving. */
  invalidate() {
    if (this.frame) return;
    this.lastTime = performance.now();
    this.schedule();
  }

  /** Posters can ask for a frame in the middle of one, so there must never be a second request. */
  private schedule() {
    if (this.frame || this.abort.signal.aborted) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = clamp((now - this.lastTime) / 1000, 0.001, 0.05);
    this.lastTime = now;

    const pendingUploads = flushTextureUploads(this.renderer);
    const isMoving = this.update(dt);
    this.renderer.render(this.scene, this.camera);

    if (isMoving || pendingUploads) this.schedule();
  };

  private update(dt: number): boolean {
    let isMoving = false;
    /** Eases a value and notes whether it still has somewhere to go. */
    const ease = (from: number, to: number, speed: number) => {
      const next = this.reduceMotion ? to : damp(from, to, speed, dt);
      if (Math.abs(next - to) < EPSILON) return to;
      isMoving = true;
      return next;
    };

    if (!this.drag.active) {
      if (Math.abs(this.fling) > 0.05) {
        this.scrollTarget += this.fling * dt;
        this.fling *= Math.exp(-(this.overscroll(this.scrollTarget) ? 14 : FLING_FRICTION) * dt);
        isMoving = true;
      } else if (!this.selected && this.overscroll(this.scrollTarget)) {
        this.scrollTarget = this.clampScroll(this.scrollTarget);
      }
    }
    this.scroll = ease(this.scroll, this.scrollTarget, this.drag.active ? 28 : 8);

    const { pointer, look } = this;
    const follow = pointer.inside && !this.reduceMotion;
    look.x = ease(look.x, follow ? pointer.x : 0, 5);
    look.y = ease(look.y, follow ? pointer.y : 0, 5);
    this.camera.position.set(look.x * 0.45, CAMERA_Y + look.y * 0.25, CAMERA_Z);
    this.camera.lookAt(look.x * 0.1, 0.12, 0);

    const reach = this.halfWidth + 1.5;
    const openItem = this.selected;
    for (const item of this.cases) {
      const isOpen = item === openItem;
      const offset = item.seatX - this.scroll;
      const isNear = Math.abs(offset) < reach || Math.abs(item.x - this.scroll) < reach;
      if (!isNear && item.open < 0.01) {
        item.x = item.seatX;
        item.open = item.hover = item.lift = 0;
        this.retire(item);
        continue;
      }

      const mesh = this.ensureMesh(item);
      mesh.visible = !item.isHidden;

      if (item.delay > 0) {
        item.delay -= dt;
        isMoving = true;
      } else {
        item.lift = ease(item.lift, 0, 6.5);
      }
      item.x = ease(item.x, item.seatX, 7);
      item.open = ease(item.open, isOpen ? 1 : 0, isOpen ? 5.2 : 6.5);
      item.hover = ease(item.hover, item === this.hovered && !isOpen ? 1 : 0, 10);
      if (item.posterReady) {
        item.uniforms!.uReveal.value = ease(item.uniforms!.uReveal.value, 1, 5);
      }
    }

    // The row parts around whatever is being pulled out, in proportion to how far out it is.
    const parted = this.cases.filter((item) => item.open > 0.001);
    for (const item of this.cases) {
      if (!item.mesh?.visible && !item.isHidden) continue;
      let x = item.x - this.scroll;
      for (const other of parted) {
        if (other === item) continue;
        const distance = Math.abs(item.seatX - other.seatX);
        x += Math.sign(item.seatX - other.seatX) * OPEN_PART * other.open * Math.exp(-distance * 0.12);
      }
      this.pose(item, x);
    }

    this.leaving = this.leaving.filter((item) => {
      if (item.delay > 0) item.delay -= dt;
      else item.lift += dt * 2.2;
      if (item.lift >= 1) {
        this.destroyCase(item);
        return false;
      }
      item.open = damp(item.open, 0, 9, dt);
      this.pose(item, item.x - this.scroll);
      isMoving = true;
      return true;
    });

    return isMoving;
  }

  private pose(item: MovieCase, x: number) {
    const mesh = item.mesh;
    if (!mesh) return;
    const pull = smooth(0, 0.5, item.open);
    const turn = smooth(0.22, 1, item.open);
    const lifted = item.lift * item.lift * 7;

    mesh.scale.y = item.height;
    mesh.position.set(
      x,
      BOARD_Y + (CASE_HEIGHT * item.height) / 2 + lifted + pull * 0.16 + item.hover * 0.05,
      item.inset + pull * (OPEN_Z - item.inset) + item.hover * 0.42
    );
    // In the hand, the case leans towards the pointer and its gloss slides with it.
    mesh.rotation.set(
      item.hover * 0.045 - this.look.y * 0.14 * turn,
      -turn * (Math.PI / 2) + this.look.x * 0.28 * turn,
      item.lift * 0.12,
      "YXZ"
    );
  }

  private resize() {
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const before = this.halfWidth;
    this.halfWidth =
      Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) *
      (CAMERA_Z - CASE_DEPTH / 2) *
      this.camera.aspect;
    if (before !== this.halfWidth && !this.selected) {
      this.scrollTarget = this.clampScroll(this.scrollTarget);
    }
    // Draw right away: resizing clears the canvas, and waiting a frame would flash black.
    if (this.cases.length > 0) {
      this.update(0.001);
      this.renderer.render(this.scene, this.camera);
    }
    this.invalidate();
  }

  private repaintSpines() {
    for (const item of [...this.cases, ...this.leaving]) {
      if (!item.mesh) continue;
      item.spine?.dispose();
      item.spine = createSpineTexture(this.renderer, item.movie.title, item.movie.favorite);
      item.uniforms!.uSpine.value = item.spine;
    }
    this.invalidate();
  }

  /* ---- Room ------------------------------------------------------------------------------ */

  private buildRoom() {
    const { scene } = this;
    scene.background = new THREE.Color("#070606");

    // Soft studio reflections for the plastic, generated once.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, 0.04);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.5;
    room.dispose();
    pmrem.dispose();

    const key = new THREE.SpotLight("#ffe9cc", 620, 40, 0.72, 0.9, 1.9);
    key.position.set(-3.5, 9, 13);
    key.target.position.set(0, -0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 6;
    key.shadow.camera.far = 26;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 5;
    scene.add(key, key.target);

    const fill = new THREE.DirectionalLight("#9fb4ff", 0.35);
    fill.position.set(8, 3, 9);
    scene.add(fill);

    const wood = createWoodTexture();
    wood.repeat.set(7, 1);
    const boardMaterial = new THREE.MeshStandardMaterial({
      map: wood,
      roughness: 0.5,
      metalness: 0,
      envMapIntensity: 0.25,
      dithering: true,
    });
    const boardGeometry = new RoundedBoxGeometry(90, 0.34, 5.4, 3, 0.05);
    const board = new THREE.Mesh(boardGeometry, boardMaterial);
    board.position.set(0, BOARD_Y - 0.17, 0.55);
    board.receiveShadow = true;
    scene.add(board);

    const wallMaterial = new THREE.MeshStandardMaterial({
      color: "#2a211b",
      roughness: 0.95,
      envMapIntensity: 0.12,
      // Large, smooth and dark is exactly where 8-bit colour shows its steps.
      dithering: true,
    });
    const wallGeometry = new THREE.PlaneGeometry(90, 24);
    const wall = new THREE.Mesh(wallGeometry, wallMaterial);
    wall.position.z = -CASE_DEPTH / 2 - 0.35;
    wall.receiveShadow = true;
    scene.add(wall);

    this.disposables.push(
      environment,
      wood,
      boardMaterial,
      boardGeometry,
      wallMaterial,
      wallGeometry,
      key
    );
  }

  setReduceMotion(reduce: boolean) {
    this.reduceMotion = reduce;
  }

  dispose() {
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    setUploadListener(null);
    this.observer.disconnect();
    [...this.cases, ...this.leaving].forEach((item) => this.destroyCase(item));
    this.disposables.forEach((item) => item.dispose());
    this.renderer.dispose();
  }
}
