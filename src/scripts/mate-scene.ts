import {
  buildMateAndTermoGeometry,
  isTermoPart,
  POUR_ANCHORS,
  type MatePart,
  type MeshGeometry,
  type SurfacePoint,
} from './mate-geometry';

interface HarvestedChar {
  char: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  muted: boolean;
}

interface Particle {
  char: string;
  glyphIndex: number;
  /** Original DOM screen position */
  startX: number;
  startY: number;
  startSize: number;
  startAlpha: number;
  /** True for characters cloned to guarantee lush 3D density on sparse pages */
  isEcho: boolean;
  /** 3D target point on the Mate & Termo surface */
  tx: number;
  ty: number;
  tz: number;
  nx: number;
  ny: number;
  nz: number;
  part: MatePart;
  isTermo: boolean;
  materialRow: number;
  detail: number;
  /** Morph animation choreography */
  delay: number;
  arcX: number;
  arcY: number;
  arcZ: number;
  /** Steam & water animation metadata */
  steamPhase: number;
  steamHeight: number;
  steamRadius: number;
  /** For water particles: true = espuma/splash droplet at impact, false = stream particle */
  waterIsSplash: boolean;
  /** Per-frame scratch values for depth sorting */
  px: number;
  py: number;
  pz: number;
  depth: number;
  vis: number;
  renderSize: number;
  renderAlpha: number;
  renderRow: number;
}

interface GlyphAtlas {
  canvas: HTMLCanvasElement;
  cellSize: number;
  charToIndex: Map<string, number>;
  isDark: boolean;
}

interface TermoPose {
  tilt: number; // clockwise Z-tilt in radians (0 = upright, ~0.88 = pouring)
  cosT: number;
  sinT: number;
  shiftX: number;
  shiftY: number;
  shiftZ: number;
  tiltFactor: number; // normalized 0..1
}

const FALLBACK_CHARS = 'LucasVidmarBuenosAiresMateTermoYerbaBombilla2026';
const STEAM_CHARS = ['~', '´', '.', '·', ',', "'", '`', 's', 'o'];
const WATER_STREAM_CHARS = ['|', ':', '~', '.', '·', 'i', 'l', "'"];
const WATER_SPLASH_CHARS = ['°', 'o', '·', '.', '~', '*'];

// Material row indices in the glyph sprite atlas
const ROW_DOM_INK = 0;
const ROW_TERMO_BODY = 1;
const ROW_METAL = 2;
const ROW_MATE_GOURD = 3;
const ROW_MATE_YERBA = 4;
const ROW_TERMO_ACCENT = 5;
const ROW_WATER = 6;
const ROW_COUNT = 7;

function partToRow(part: MatePart): number {
  switch (part) {
    case 'termo-body':
      return ROW_TERMO_BODY;
    case 'termo-metal':
    case 'mate-virola':
    case 'mate-bombilla':
      return ROW_METAL;
    case 'mate-gourd':
      return ROW_MATE_GOURD;
    case 'mate-yerba':
      return ROW_MATE_YERBA;
    case 'termo-handle':
    case 'termo-spout':
      return ROW_TERMO_ACCENT;
    case 'water':
      return ROW_WATER;
    case 'steam':
      return ROW_DOM_INK;
  }
}

function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark');
}

function getPaletteColors(dark: boolean): string[] {
  if (dark) {
    return [
      '#F5F5F5', // 0: DOM primary ink & metallic highlights
      '#84B59A', // 1: Termo body (classic muted Stanley sage-green)
      '#E8EEF4', // 2: Alpaca virola / bombilla / stainless steel
      '#D6B28D', // 3: Mate calabaza / warm leather gourd
      '#8CC46E', // 4: Yerba mate montañita
      '#A6ADB5', // 5: Termo handle & pico cebador
      '#9AD6F5', // 6: Hot water stream & espuma
    ];
  }
  return [
    '#111111', // 0: DOM primary ink
    '#18362B', // 1: Termo body (classic deep Stanley hammertone forest)
    '#4A5560', // 2: Alpaca virola / bombilla / brushed steel
    '#452818', // 3: Mate calabaza / rich leather gourd
    '#3B6B28', // 4: Yerba mate montañita
    '#181A1C', // 5: Termo handle & pico cebador
    '#296E91', // 6: Hot water stream & espuma
  ];
}

function buildGlyphAtlas(uniqueChars: string[], dark: boolean): GlyphAtlas {
  const cellSize = 36;
  const cols = Math.max(1, uniqueChars.length);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellSize;
  canvas.height = ROW_COUNT * cellSize;
  const ctx = canvas.getContext('2d');

  const charToIndex = new Map<string, number>();
  uniqueChars.forEach((ch, idx) => charToIndex.set(ch, idx));

  if (ctx) {
    const colors = getPaletteColors(dark);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let row = 0; row < ROW_COUNT; row++) {
      ctx.fillStyle = colors[row];
      const weight = row === ROW_DOM_INK ? 400 : 500;
      ctx.font = `${weight} 25px "Noto Sans", ui-sans-serif, system-ui, -apple-system, sans-serif`;
      const cy = row * cellSize + cellSize * 0.52;
      for (let col = 0; col < cols; col++) {
        const cx = col * cellSize + cellSize * 0.5;
        ctx.fillText(uniqueChars[col], cx, cy);
      }
    }
  }

  return { canvas, cellSize, charToIndex, isDark: dark };
}

/**
 * Walks all visible text nodes inside the viewport and extracts every non-whitespace character
 * along with its exact screen position, size, and muted state.
 */
function harvestViewportCharacters(): HarvestedChar[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const results: HarvestedChar[] = [];
  const dark = isDarkMode();

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG' || tag === 'TITLE') {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest('[data-mate-overlay]')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !/\S/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;

      const rect = parent.getBoundingClientRect();
      if (rect.width <= 1 && rect.height <= 1) return NodeFilter.FILTER_REJECT;
      if (rect.bottom < -16 || rect.top > vh + 16 || rect.right < -16 || rect.left > vw + 16) {
        return NodeFilter.FILTER_REJECT;
      }

      const style = window.getComputedStyle(parent);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) < 0.08
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      if (
        style.getPropertyValue('clip') === 'rect(0px, 0px, 0px, 0px)' ||
        style.clipPath === 'inset(50%)'
      ) {
        return NodeFilter.FILTER_REJECT;
      }

      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const range = document.createRange();
  let current: Node | null;

  while ((current = walker.nextNode())) {
    const text = current.nodeValue ?? '';
    const parent = current.parentElement;
    if (!parent) continue;

    const style = window.getComputedStyle(parent);
    const size = parseFloat(style.fontSize) || 15;
    const weight = parseInt(style.fontWeight, 10) >= 500 ? 500 : 400;

    let muted = false;
    const match = style.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (match) {
      const lum = (Number(match[1]) + Number(match[2]) + Number(match[3])) / 3;
      muted = dark ? lum < 210 : lum > 55;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\s/.test(ch)) continue;
      range.setStart(current, i);
      range.setEnd(current, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width < 0.5 || r.height < 0.5) continue;
      if (r.bottom < -12 || r.top > vh + 12 || r.right < -12 || r.left > vw + 12) continue;

      results.push({
        char: ch,
        x: r.left + r.width * 0.5,
        y: r.top + r.height * 0.5,
        size,
        weight,
        muted,
      });
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// 3x3 Rotation Matrix Utilities (Gimbal-lock-free trackball orbit)
// ---------------------------------------------------------------------------

function mulMat3(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3 + 0] * b[0 * 3 + c] +
        a[r * 3 + 1] * b[1 * 3 + c] +
        a[r * 3 + 2] * b[2 * 3 + c];
    }
  }
  return out;
}

function rotYMat(angle: number): Float64Array {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return new Float64Array([c, 0, s, 0, 1, 0, -s, 0, c]);
}

function rotXMat(angle: number): Float64Array {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return new Float64Array([1, 0, 0, 0, c, -s, 0, s, c]);
}

function orthonormalize(m: Float64Array): void {
  let x0 = m[0], x1 = m[1], x2 = m[2];
  let len = Math.hypot(x0, x1, x2) || 1;
  x0 /= len; x1 /= len; x2 /= len;

  let y0 = m[3], y1 = m[4], y2 = m[5];
  const dot = x0 * y0 + x1 * y1 + x2 * y2;
  y0 -= dot * x0; y1 -= dot * x1; y2 -= dot * x2;
  len = Math.hypot(y0, y1, y2) || 1;
  y0 /= len; y1 /= len; y2 /= len;

  const z0 = x1 * y2 - x2 * y1;
  const z1 = x2 * y0 - x0 * y2;
  const z2 = x0 * y1 - x1 * y0;

  m[0] = x0; m[1] = x1; m[2] = x2;
  m[3] = y0; m[4] = y1; m[5] = y2;
  m[6] = z0; m[7] = z1; m[8] = z2;
}

function makeHeroRotation(): Float64Array {
  return mulMat3(rotXMat(0.24), rotYMat(-0.34));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// ---------------------------------------------------------------------------
// Main Interactive 3D Mate & Termo Controller
// ---------------------------------------------------------------------------

class Mate3DExperience {
  private active = false;
  private state: 'idle' | 'entering' | 'interactive' | 'exiting' | 'fading_out' = 'idle';

  private overlay: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  private pageContainer: HTMLElement | null = null;
  private savedScrollY = 0;
  private savedOverflow = '';
  private savedBodyPaddingRight = '';
  private pageHidden = false;

  private geometry: MeshGeometry | null = null;
  private particles: Particle[] = [];
  private sortOrder: Int32Array = new Int32Array(0);
  private atlas: GlyphAtlas | null = null;

  // Software Z-buffer for crisp real-time 3D occlusion
  private zBufW = 240;
  private zBufH = 180;
  private zBuf = new Float32Array(240 * 180);
  private vProjX = new Float32Array(0);
  private vProjY = new Float32Array(0);
  private vProjZ = new Float32Array(0);

  // Camera & Interaction state
  private rot = makeHeroRotation();
  private velY = 0.24;
  private velX = 0;
  private hasUserDragged = false;
  private userIdleSeconds = 0;
  private zoom = 1;
  private targetZoom = 1;
  private reducedMotion = false;

  // Pointer, drag, click-vs-drag, & pinch tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastDragX = 0;
  private lastDragY = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownTime = 0;
  private totalPointerTravel = 0;
  private isDragging = false;
  private lastPinchDist = 0;
  private frameCounter = 0;

  // "Cebar el Mate" pour animation state
  private isPouring = false;
  private pourElapsed = 0;
  private pourHoldEnd = 2.55;
  private steamBoost = 0;

  // Timing
  private rafId = 0;
  private stateStartTime = 0;
  private lastFrameTime = 0;
  private elapsedTime = 0;
  private triggerOriginX = 0;
  private triggerOriginY = 0;

  // Bound event handlers
  private onResizeBound = () => this.handleResize();
  private onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private onWheelBound = (e: WheelEvent) => this.handleWheel(e);

  public launch(triggerEl?: HTMLElement | null): void {
    if (this.active) return;
    this.active = true;
    this.pageHidden = false;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    if (triggerEl) {
      const r = triggerEl.getBoundingClientRect();
      this.triggerOriginX = r.left + r.width * 0.5;
      this.triggerOriginY = r.top + r.height * 0.5;
    } else {
      this.triggerOriginX = window.innerWidth * 0.5;
      this.triggerOriginY = window.innerHeight * 0.85;
    }

    // 1. Harvest every visible character BEFORE touching scroll/overflow
    const harvested = harvestViewportCharacters();

    // 2. Build 3D Mate & Termo geometry
    const isNarrow = window.innerWidth < 640;
    const densityScale = isNarrow ? 0.78 : 1.05;
    this.geometry = buildMateAndTermoGeometry(densityScale);

    const vCount = this.geometry.vertices.length / 3;
    this.vProjX = new Float32Array(vCount);
    this.vProjY = new Float32Array(vCount);
    this.vProjZ = new Float32Array(vCount);

    // 3. Reset camera & pour states
    this.rot = makeHeroRotation();
    this.velY = this.reducedMotion ? 0 : 0.24;
    this.velX = 0;
    this.hasUserDragged = false;
    this.userIdleSeconds = 0;
    this.zoom = 1;
    this.targetZoom = 1;
    this.activePointers.clear();
    this.isDragging = false;
    this.isPouring = false;
    this.pourElapsed = 0;
    this.pourHoldEnd = 2.55;
    this.steamBoost = 0;

    this.buildParticlesAndAtlas(harvested, this.geometry.points);

    // 4. Create fullscreen canvas overlay
    this.createOverlay();

    // 5. Lock scroll WITHOUT horizontal scrollbar layout jump
    this.savedScrollY = window.scrollY;
    this.savedOverflow = document.documentElement.style.overflow;
    this.savedBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarW = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    if (scrollbarW > 0) {
      document.body.style.paddingRight = `${scrollbarW}px`;
    }
    document.documentElement.style.overflow = 'hidden';

    this.pageContainer = document.body.firstElementChild as HTMLElement | null;

    // 6. Start animation loop (first frame paints exact DOM positions before hiding DOM underneath)
    const now = performance.now();
    this.state = 'entering';
    this.stateStartTime = now;
    this.lastFrameTime = now;
    this.elapsedTime = 0;

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);

    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private buildParticlesAndAtlas(harvested: HarvestedChar[], surfacePoints: SurfacePoint[]): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dark = isDarkMode();

    const sourceChars: HarvestedChar[] =
      harvested.length > 0
        ? harvested
        : Array.from(FALLBACK_CHARS).map((ch, idx) => ({
            char: ch,
            x: vw * 0.5 + Math.cos(idx) * 120,
            y: vh * 0.5 + Math.sin(idx) * 120,
            size: 15,
            weight: 400,
            muted: false,
          }));

    const uniqueSet = new Set<string>();
    for (const h of sourceChars) uniqueSet.add(h.char);
    for (const s of STEAM_CHARS) uniqueSet.add(s);
    for (const w of WATER_STREAM_CHARS) uniqueSet.add(w);
    for (const w of WATER_SPLASH_CHARS) uniqueSet.add(w);
    const uniqueChars = Array.from(uniqueSet);
    this.atlas = buildGlyphAtlas(uniqueChars, dark);

    const solidPts = surfacePoints.filter((p) => p.part !== 'steam' && p.part !== 'water');
    const steamPts = surfacePoints.filter((p) => p.part === 'steam');

    const initR = this.rot;
    const indexedSolid = solidPts.map((p, idx) => {
      const rx = initR[0] * p.x + initR[1] * p.y + initR[2] * p.z;
      const ry = initR[3] * p.x + initR[4] * p.y + initR[5] * p.z;
      const jitter = Math.sin(idx * 12.9898) * 0.35;
      return { p, key: rx * 1.15 - ry * 0.55 + jitter };
    });
    indexedSolid.sort((a, b) => a.key - b.key);

    const indexedChars = sourceChars.map((h, idx) => {
      const nx = (h.x - vw * 0.5) / Math.max(1, vw * 0.5);
      const ny = (h.y - vh * 0.5) / Math.max(1, vh * 0.5);
      const jitter = Math.sin(idx * 78.233) * 0.25;
      return { h, key: nx * 1.15 + ny * 0.55 + jitter };
    });
    indexedChars.sort((a, b) => a.key - b.key);

    const particles: Particle[] = [];
    const maxDist = Math.hypot(vw, vh) || 1;

    const createParticle = (
      h: HarvestedChar,
      pt: SurfacePoint,
      isEcho: boolean,
      idx: number,
      overrideChar?: string,
      waterIsSplash = false
    ): Particle => {
      const distFromMate = Math.hypot(h.x - this.triggerOriginX, h.y - this.triggerOriginY);
      const waveDelay = (distFromMate / maxDist) * 0.48;
      const echoDelay = isEcho ? 0.08 + ((idx * 0.618033) % 1) * 0.18 : 0;
      const jitterDelay = ((idx * 0.381966) % 1) * 0.12;

      const swirlAngle = idx * 2.399963;
      const swirlMag = this.reducedMotion ? 0 : 0.35 + ((idx * 0.713) % 1) * 0.85;

      const ch =
        overrideChar ??
        (pt.part === 'steam' ? STEAM_CHARS[idx % STEAM_CHARS.length] : h.char);
      const glyphIndex = this.atlas?.charToIndex.get(ch) ?? 0;

      return {
        char: ch,
        glyphIndex,
        startX: h.x,
        startY: h.y,
        startSize: h.size,
        startAlpha: h.muted ? 0.62 : 0.96,
        isEcho,
        tx: pt.x,
        ty: pt.y,
        tz: pt.z,
        nx: pt.nx,
        ny: pt.ny,
        nz: pt.nz,
        part: pt.part,
        isTermo: isTermoPart(pt.part) || (pt.part === 'steam' && pt.x < 0),
        materialRow: partToRow(pt.part),
        detail: pt.detail,
        delay: this.reducedMotion ? waveDelay * 0.25 : waveDelay + echoDelay + jitterDelay,
        arcX: Math.cos(swirlAngle) * swirlMag * 120,
        arcY: Math.sin(swirlAngle) * swirlMag * 90 - 45 * swirlMag,
        arcZ: (idx % 2 === 0 ? 1 : -1) * swirlMag * 0.6,
        steamPhase: pt.steamPhase ?? 0,
        steamHeight: pt.steamHeight ?? 0.5,
        steamRadius: pt.steamRadius ?? 0.12,
        waterIsSplash,
        px: h.x,
        py: h.y,
        pz: 0,
        depth: 5,
        vis: 1,
        renderSize: h.size,
        renderAlpha: 1,
        renderRow: ROW_DOM_INK,
      };
    };

    const M = indexedSolid.length;
    const N = indexedChars.length;

    if (N >= M) {
      const cap = Math.min(N, Math.max(M, 3800));
      for (let i = 0; i < cap; i++) {
        const charIdx = Math.floor((i / cap) * N);
        const h = indexedChars[charIdx].h;
        const solidIdx = i < M ? i : (i * 197) % M;
        const basePt = indexedSolid[solidIdx].p;
        const pt: SurfacePoint =
          i < M
            ? basePt
            : {
                ...basePt,
                x: basePt.x + Math.sin(i * 3.1) * 0.014,
                y: basePt.y + Math.cos(i * 2.7) * 0.014,
                z: basePt.z + Math.sin(i * 4.3) * 0.014,
              };
        particles.push(createParticle(h, pt, false, i));
      }
    } else {
      const usedPoint = new Uint8Array(M);
      for (let i = 0; i < N; i++) {
        const ptIdx = Math.min(M - 1, Math.floor(((i + 0.5) / N) * M));
        usedPoint[ptIdx] = 1;
        particles.push(createParticle(indexedChars[i].h, indexedSolid[ptIdx].p, false, i));
      }
      let echoCounter = 0;
      for (let j = 0; j < M; j++) {
        if (usedPoint[j]) continue;
        const charIdx = Math.min(N - 1, Math.floor((j / M) * N));
        particles.push(createParticle(indexedChars[charIdx].h, indexedSolid[j].p, true, N + echoCounter));
        echoCounter++;
      }
    }

    // Rising steam wisps
    for (let k = 0; k < steamPts.length; k++) {
      const src = indexedChars[(k * 13) % N].h;
      particles.push(createParticle(src, steamPts[k], true, particles.length));
    }

    // Dedicated hot water stream + splash/espuma particles for "cebar el mate"
    const streamCount = 68;
    for (let w = 0; w < streamCount; w++) {
      const src = indexedChars[(w * 7) % N].h;
      const ch = WATER_STREAM_CHARS[w % WATER_STREAM_CHARS.length];
      particles.push(
        createParticle(
          src,
          {
            x: POUR_ANCHORS.spoutTip.x,
            y: POUR_ANCHORS.spoutTip.y,
            z: POUR_ANCHORS.spoutTip.z,
            nx: 0,
            ny: 0.3,
            nz: 0.95,
            part: 'water',
            detail: ((w * 0.37) % 1) - 0.5,
            steamPhase: w / streamCount,
            steamHeight: 0.02 + ((w * 0.618) % 1) * 0.025, // micro radial stream thickness
            steamRadius: ((w * 2.3999) % (Math.PI * 2)),   // phase angle around stream core
          },
          true,
          particles.length,
          ch,
          false
        )
      );
    }

    const splashCount = 24;
    for (let sp = 0; sp < splashCount; sp++) {
      const src = indexedChars[(sp * 11) % N].h;
      const ch = WATER_SPLASH_CHARS[sp % WATER_SPLASH_CHARS.length];
      particles.push(
        createParticle(
          src,
          {
            x: POUR_ANCHORS.mateWell.x,
            y: POUR_ANCHORS.mateWell.y,
            z: POUR_ANCHORS.mateWell.z,
            nx: 0,
            ny: 0.8,
            nz: 0.6,
            part: 'water',
            detail: ((sp * 0.43) % 1) - 0.5,
            steamPhase: sp / splashCount,
            steamHeight: 0.08 + ((sp * 0.71) % 1) * 0.09,
            steamRadius: 0.06 + ((sp * 0.53) % 1) * 0.10,
          },
          true,
          particles.length,
          ch,
          true
        )
      );
    }

    this.particles = particles;
    this.sortOrder = new Int32Array(particles.length);
    for (let i = 0; i < particles.length; i++) this.sortOrder[i] = i;
  }

  private createOverlay(): void {
    const overlay = document.createElement('div');
    overlay.setAttribute('data-mate-overlay', 'true');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Interactive 3D Mate and Termo');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden;opacity:1;';

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab;';
    overlay.appendChild(canvas);

    // Minimal top-right close button (no bottom instructions)
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'back';
    closeBtn.setAttribute('aria-label', 'Return to page');
    closeBtn.className =
      'font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant ink-link cursor-pointer';
    closeBtn.style.cssText =
      'position:fixed;top:24px;right:24px;z-index:10000;opacity:0;transition:opacity 400ms ease-out;padding:2px 4px;';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.exit();
    });
    overlay.appendChild(closeBtn);

    document.body.appendChild(overlay);

    this.overlay = overlay;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.handleResize();

    requestAnimationFrame(() => {
      setTimeout(() => {
        if (this.state === 'entering' || this.state === 'interactive') {
          closeBtn.style.opacity = '1';
        }
      }, 650);
    });

    canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.handlePointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.handlePointerUp(e));
    canvas.addEventListener('wheel', this.onWheelBound, { passive: false });
  }

  private handleResize(): void {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    this.canvas.width = Math.round(vw * dpr);
    this.canvas.height = Math.round(vh * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const aspect = vh / Math.max(1, vw);
    this.zBufW = 240;
    this.zBufH = Math.max(130, Math.min(280, Math.round(this.zBufW * aspect)));
    this.zBuf = new Float32Array(this.zBufW * this.zBufH);
  }

  /**
   * Pixel-accurate 3D hit test to check whether the pointer is over the Termo
   * (respecting depth so clicking the Mate when it's in front of the Termo won't misfire).
   */
  private isPointOnTermo(clientX: number, clientY: number): boolean {
    let closestTermoDepth = Infinity;
    let closestMateDepth = Infinity;
    const hitRadiusSq = 28 * 28;

    const particles = this.particles;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.vis || p.part === 'steam' || p.part === 'water') continue;
      const dx = p.px - clientX;
      const dy = p.py - clientY;
      if (dx * dx + dy * dy <= hitRadiusSq) {
        if (p.isTermo) {
          if (p.depth < closestTermoDepth) closestTermoDepth = p.depth;
        } else {
          if (p.depth < closestMateDepth) closestMateDepth = p.depth;
        }
      }
    }

    return closestTermoDepth < Infinity && closestTermoDepth <= closestMateDepth + 0.08;
  }

  private startCebar(): void {
    if (this.state !== 'interactive' && this.state !== 'entering') return;
    if (this.isPouring) {
      // If clicked while already pouring, extend the pour slightly!
      if (this.pourElapsed < this.pourHoldEnd) {
        this.pourHoldEnd = Math.min(4.6, this.pourHoldEnd + 1.15);
      } else {
        // Already returning upright: smoothly pour again from current angle
        this.pourElapsed = 0.45;
        this.pourHoldEnd = 2.55;
      }
      return;
    }
    this.isPouring = true;
    this.pourElapsed = 0;
    this.pourHoldEnd = 2.55;
  }

  private computeTermoPose(): TermoPose {
    if (!this.isPouring) {
      return { tilt: 0, cosT: 1, sinT: 0, shiftX: 0, shiftY: 0, shiftZ: 0, tiltFactor: 0 };
    }

    const tiltUpDur = 0.65;
    const tiltDownDur = 0.80;
    const t = this.pourElapsed;
    let factor = 0;

    if (t < tiltUpDur) {
      factor = easeInOutCubic(t / tiltUpDur);
    } else if (t < this.pourHoldEnd) {
      // Gentle natural wrist micro-sway while cebando
      const holdT = t - tiltUpDur;
      factor = 1 + Math.sin(holdT * 3.4) * 0.018;
    } else if (t < this.pourHoldEnd + tiltDownDur) {
      factor = 1 - easeInOutCubic((t - this.pourHoldEnd) / tiltDownDur);
    } else {
      this.isPouring = false;
      return { tilt: 0, cosT: 1, sinT: 0, shiftX: 0, shiftY: 0, shiftZ: 0, tiltFactor: 0 };
    }

    const tilt = factor * 0.88; // ~50.4 deg classic cebada tilt
    const clampedF = Math.max(0, Math.min(1, factor));
    return {
      tilt,
      cosT: Math.cos(tilt),
      sinT: Math.sin(tilt),
      shiftX: clampedF * -0.18,
      shiftY: clampedF * 0.34,
      shiftZ: clampedF * 0.12,
      tiltFactor: clampedF,
    };
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.canvas || this.state === 'exiting' || this.state === 'fading_out') return;
    this.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.pointerDownTime = performance.now();
      this.totalPointerTravel = 0;
      this.velX = 0;
      this.velY = 0;
      this.canvas.style.cursor = 'grabbing';
    } else if (this.activePointers.size === 2) {
      this.isDragging = false;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.state === 'exiting' || this.state === 'fading_out') return;

    // Hover feedback over the clickable Termo when not dragging
    if (!this.activePointers.has(e.pointerId)) {
      if (this.canvas && this.state === 'interactive') {
        this.canvas.style.cursor = this.isPointOnTermo(e.clientX, e.clientY) ? 'pointer' : 'grab';
      }
      return;
    }

    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.lastPinchDist > 4) {
        const factor = dist / this.lastPinchDist;
        this.targetZoom = Math.max(0.58, Math.min(2.25, this.targetZoom * factor));
        this.markUserInteracted();
      }
      this.lastPinchDist = dist;
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.totalPointerTravel += Math.hypot(dx, dy);

    const sens = 0.0072;
    const angleY = dx * sens;
    const angleX = dy * sens;

    this.rot = mulMat3(rotYMat(angleY), this.rot);
    this.rot = mulMat3(rotXMat(angleX), this.rot);

    this.velY = this.velY * 0.45 + angleY * 60 * 0.55;
    this.velX = this.velX * 0.45 + angleX * 60 * 0.55;

    if (this.totalPointerTravel > 6) {
      this.markUserInteracted();
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    const wasSingleClick =
      this.activePointers.size === 1 &&
      this.totalPointerTravel < 8 &&
      Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) < 8 &&
      performance.now() - this.pointerDownTime < 450;

    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }
    if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.lastDragX = remaining.x;
      this.lastDragY = remaining.y;
      this.isDragging = true;
    } else if (this.activePointers.size === 0) {
      this.isDragging = false;
      if (wasSingleClick && this.state !== 'exiting' && this.state !== 'fading_out') {
        if (this.isPointOnTermo(e.clientX, e.clientY)) {
          this.startCebar();
        }
      }
      if (this.canvas) {
        this.canvas.style.cursor = this.isPointOnTermo(e.clientX, e.clientY) ? 'pointer' : 'grab';
      }
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.state === 'exiting' || this.state === 'fading_out') return;
    const delta = -e.deltaY * 0.0012;
    this.targetZoom = Math.max(0.58, Math.min(2.25, this.targetZoom * (1 + delta)));
    this.markUserInteracted();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.exit();
      return;
    }
    if (this.state === 'exiting' || this.state === 'fading_out') return;
    const step = 0.14;
    if (e.key === 'ArrowLeft') {
      this.rot = mulMat3(rotYMat(-step), this.rot);
      this.markUserInteracted();
    } else if (e.key === 'ArrowRight') {
      this.rot = mulMat3(rotYMat(step), this.rot);
      this.markUserInteracted();
    } else if (e.key === 'ArrowUp') {
      this.rot = mulMat3(rotXMat(-step), this.rot);
      this.markUserInteracted();
    } else if (e.key === 'ArrowDown') {
      this.rot = mulMat3(rotXMat(step), this.rot);
      this.markUserInteracted();
    } else if (e.key === '+' || e.key === '=') {
      this.targetZoom = Math.min(2.25, this.targetZoom * 1.12);
      this.markUserInteracted();
    } else if (e.key === '-' || e.key === '_') {
      this.targetZoom = Math.max(0.58, this.targetZoom / 1.12);
      this.markUserInteracted();
    } else if (e.key === 'r' || e.key === 'R') {
      this.rot = makeHeroRotation();
      this.velX = 0;
      this.velY = this.reducedMotion ? 0 : 0.18;
      this.targetZoom = 1;
    }
  }

  private markUserInteracted(): void {
    this.hasUserDragged = true;
    this.userIdleSeconds = 0;
  }

  public exit(): void {
    if (!this.active || this.state === 'exiting' || this.state === 'fading_out') return;
    this.state = 'exiting';
    this.stateStartTime = performance.now();
    this.isDragging = false;
    this.activePointers.clear();

    // Gently finish pouring if exiting mid-cebar
    if (this.isPouring && this.pourElapsed < this.pourHoldEnd) {
      this.pourElapsed = this.pourHoldEnd;
    }

    if (this.overlay) {
      const buttons = this.overlay.querySelectorAll('button');
      buttons.forEach((el) => {
        (el as HTMLElement).style.opacity = '0';
        (el as HTMLElement).style.pointerEvents = 'none';
      });
    }
  }

  /**
   * Flicker-free handoff back to the live DOM:
   * 1. Keep the final landed canvas frame painted on top at opacity 1.
   * 2. Restore the real DOM at opacity 1 underneath (no fade-from-0 blink!).
   * 3. Wait one rAF so the DOM is guaranteed composited underneath.
   * 4. Smoothly dissolve the overlay from opacity 1 -> 0, then clean up scroll lock.
   */
  private beginSeamlessCleanup(): void {
    if (this.state === 'fading_out') return;
    this.state = 'fading_out';
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);

    if (this.pageContainer) {
      this.pageContainer.style.transition = 'none';
      this.pageContainer.style.opacity = '1';
      this.pageContainer.style.pointerEvents = '';
    }

    const overlay = this.overlay;
    if (!overlay) {
      this.finishCleanup();
      return;
    }

    overlay.style.pointerEvents = 'none';
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        overlay.style.transition = 'opacity 140ms ease-out';
        overlay.style.opacity = '0';
        window.setTimeout(() => this.finishCleanup(), 160);
      });
    });
  }

  private finishCleanup(): void {
    if (this.overlay) {
      this.overlay.remove();
    }
    document.documentElement.style.overflow = this.savedOverflow;
    document.body.style.paddingRight = this.savedBodyPaddingRight;
    window.scrollTo(0, this.savedScrollY);

    this.overlay = null;
    this.canvas = null;
    this.ctx = null;
    this.active = false;
    this.state = 'idle';
  }

  // -------------------------------------------------------------------------
  // Software Z-Buffer Rasterization (with live Termo tilt transform!)
  // -------------------------------------------------------------------------

  private rasterizeZBuffer(
    vw: number,
    vh: number,
    cx: number,
    cy: number,
    camDist: number,
    fovScale: number,
    pose: TermoPose
  ): void {
    const geom = this.geometry;
    if (!geom) return;

    const verts = geom.vertices;
    const isTermoVert = geom.vertexIsTermo;
    const indices = geom.indices;
    const r = this.rot;
    const zw = this.zBufW;
    const zh = this.zBufH;
    const zbuf = this.zBuf;
    zbuf.fill(1e9);

    const sxScale = zw / Math.max(1, vw);
    const syScale = zh / Math.max(1, vh);

    const vCount = verts.length / 3;
    const vpx = this.vProjX;
    const vpy = this.vProjY;
    const vpz = this.vProjZ;

    const pivX = POUR_ANCHORS.termoPivot.x;
    const pivY = POUR_ANCHORS.termoPivot.y;
    const hasTilt = pose.tiltFactor > 0.0005;

    for (let i = 0; i < vCount; i++) {
      let vx = verts[i * 3];
      let vy = verts[i * 3 + 1];
      let vz = verts[i * 3 + 2];

      if (hasTilt && isTermoVert[i]) {
        const dx = vx - pivX;
        const dy = vy - pivY;
        vx = pivX + pose.shiftX + dx * pose.cosT + dy * pose.sinT;
        vy = pivY + pose.shiftY - dx * pose.sinT + dy * pose.cosT;
        vz = vz + pose.shiftZ;
      }

      const rx = r[0] * vx + r[1] * vy + r[2] * vz;
      const ry = r[3] * vx + r[4] * vy + r[5] * vz;
      const rz = r[6] * vx + r[7] * vy + r[8] * vz;
      const depth = camDist - rz;
      const invD = fovScale / Math.max(0.25, depth);
      vpx[i] = (cx + rx * invD) * sxScale;
      vpy[i] = (cy - ry * invD) * syScale;
      vpz[i] = depth;
    }

    const triCount = indices.length;
    for (let t = 0; t < triCount; t += 3) {
      const i0 = indices[t];
      const i1 = indices[t + 1];
      const i2 = indices[t + 2];

      const x0 = vpx[i0], y0 = vpy[i0], z0 = vpz[i0];
      const x1 = vpx[i1], y1 = vpy[i1], z1 = vpz[i1];
      const x2 = vpx[i2], y2 = vpy[i2], z2 = vpz[i2];

      if (z0 < 0.3 || z1 < 0.3 || z2 < 0.3) continue;

      const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (Math.abs(area) < 1e-4) continue;
      const invArea = 1 / area;

      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxX = Math.min(zw - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxY = Math.min(zh - 1, Math.ceil(Math.max(y0, y1, y2)));
      if (minX > maxX || minY > maxY) continue;

      for (let py = minY; py <= maxY; py++) {
        const sy = py + 0.5;
        const rowOffset = py * zw;
        for (let px = minX; px <= maxX; px++) {
          const sx = px + 0.5;
          const w0 = ((x1 - sx) * (y2 - sy) - (y1 - sy) * (x2 - sx)) * invArea;
          const w1 = ((x2 - sx) * (y0 - sy) - (y2 - sy) * (x0 - sx)) * invArea;
          const w2 = 1 - w0 - w1;
          if (w0 >= -0.01 && w1 >= -0.01 && w2 >= -0.01) {
            const depth = w0 * z0 + w1 * z1 + w2 * z2;
            const idx = rowOffset + px;
            if (depth < zbuf[idx]) zbuf[idx] = depth;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Main 60 FPS Render Loop
  // -------------------------------------------------------------------------

  private tick(now: number): void {
    if (!this.active || !this.ctx || !this.atlas || this.state === 'fading_out') return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsedTime += dt;
    this.frameCounter++;

    const dark = isDarkMode();
    if (this.atlas.isDark !== dark) {
      this.atlas = buildGlyphAtlas(Array.from(this.atlas.charToIndex.keys()), dark);
    }

    // Advance cebar animation & warm steam boost
    if (this.isPouring) {
      this.pourElapsed += dt;
    }
    const pose = this.computeTermoPose();

    // Water stream active window: starts as Termo tilts over, tail drains cleanly into mate
    const streamStart = 0.56;
    const streamFadeOutStart = this.pourHoldEnd - 0.10;
    let streamHead = 0; // 0..1 how far the leading edge has fallen from spout to mate
    let streamTail = 0; // 0..1 how far the trailing edge has drained after pour stops
    let streamActive = false;

    if (this.isPouring && this.pourElapsed >= streamStart) {
      streamHead = Math.min(1, (this.pourElapsed - streamStart) / 0.24);
      if (this.pourElapsed > streamFadeOutStart) {
        streamTail = Math.min(1, (this.pourElapsed - streamFadeOutStart) / 0.28);
      }
      streamActive = streamHead > streamTail + 0.02;
    }

    if (streamActive && streamHead > 0.75) {
      this.steamBoost = Math.min(1, this.steamBoost + dt * 2.2);
    } else {
      this.steamBoost = Math.max(0, this.steamBoost - dt * 0.26);
    }

    // Compute live world coordinates of the tilted pico cebador tip
    const pivX = POUR_ANCHORS.termoPivot.x;
    const pivY = POUR_ANCHORS.termoPivot.y;
    const sDx = POUR_ANCHORS.spoutTip.x - pivX;
    const sDy = POUR_ANCHORS.spoutTip.y - pivY;
    const spoutX = pivX + pose.shiftX + sDx * pose.cosT + sDy * pose.sinT;
    const spoutY = pivY + pose.shiftY - sDx * pose.sinT + sDy * pose.cosT;
    const spoutZ = POUR_ANCHORS.spoutTip.z + pose.shiftZ;

    // Smooth zoom interpolation
    this.zoom += (this.targetZoom - this.zoom) * Math.min(1, dt * 11);

    // Rotational physics
    if (!this.isDragging) {
      if (!this.hasUserDragged) {
        const targetSpin = this.reducedMotion ? 0 : 0.24;
        this.velY += (targetSpin - this.velY) * Math.min(1, dt * 3);
      } else {
        const damping = Math.pow(0.045, dt);
        this.velY *= damping;
        this.velX *= damping;
        this.userIdleSeconds += dt;
        if (!this.reducedMotion && this.userIdleSeconds > 5 && Math.hypot(this.velX, this.velY) < 0.04) {
          this.velY += (0.09 - this.velY) * dt * 0.4;
        }
      }

      if (Math.abs(this.velY) > 1e-4) {
        this.rot = mulMat3(rotYMat(this.velY * dt), this.rot);
      }
      if (Math.abs(this.velX) > 1e-4) {
        this.rot = mulMat3(rotXMat(this.velX * dt), this.rot);
      }
    }

    if (this.frameCounter % 60 === 0) {
      orthonormalize(this.rot);
    }

    // State timeline progression
    const stateElapsed = (now - this.stateStartTime) / 1000;
    const enterDuration = this.reducedMotion ? 0.65 : 1.95;
    const exitDuration = this.reducedMotion ? 0.45 : 1.0;

    let globalMorph = 1;
    let shouldBeginCleanup = false;
    if (this.state === 'entering') {
      globalMorph = Math.min(1, stateElapsed / enterDuration);
      if (stateElapsed >= enterDuration + 0.65) {
        this.state = 'interactive';
      }
    } else if (this.state === 'exiting') {
      globalMorph = Math.max(0, 1 - stateElapsed / exitDuration);
      // Every particle finishes landing at ~exitDuration * 0.98; draw one clean landed frame then crossfade
      if (stateElapsed >= exitDuration + 0.03) {
        shouldBeginCleanup = true;
      }
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = vw * 0.5;
    const cy = vh * 0.51;
    const minDim = Math.min(vw, vh);
    const camDist = 5.4;
    const fovScale = minDim * 1.48 * this.zoom;

    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark ? '#141414' : '#FFFFFF';
    ctx.fillRect(0, 0, vw, vh);

    // 1. Rasterize Z-buffer
    const occlusionStrength =
      this.state === 'exiting'
        ? smoothstep(0.25, 0.78, globalMorph)
        : smoothstep(0.35, 0.92, globalMorph);

    if (occlusionStrength > 0.01) {
      this.rasterizeZBuffer(vw, vh, cx, cy, camDist, fovScale, pose);
    }

    // 2. Ground contact shadows (Termo shadow softens as Termo lifts during cebar!)
    const upY = this.rot[4];
    if (occlusionStrength > 0.05 && upY > 0.05) {
      this.drawGroundShadow(
        ctx,
        cx,
        cy,
        camDist,
        fovScale,
        dark,
        occlusionStrength * Math.min(1, upY * 1.4),
        pose
      );
    }

    // 3. Transform, light, and project every character particle
    const r = this.rot;
    const r0 = r[0], r1 = r[1], r2 = r[2];
    const r3 = r[3], r4 = r[4], r5 = r[5];
    const r6 = r[6], r7 = r[7], r8 = r[8];

    const l1x = 0.52, l1y = 0.65, l1z = 0.55;
    const l2x = -0.72, l2y = 0.30, l2z = -0.45;
    const hLen = Math.hypot(l1x, l1y, l1z + 1);
    const hx = l1x / hLen, hy = l1y / hLen, hz = (l1z + 1) / hLen;

    const zw = this.zBufW;
    const zh = this.zBufH;
    const zbuf = this.zBuf;
    const sxScale = zw / Math.max(1, vw);
    const syScale = zh / Math.max(1, vh);

    const baseGlyphSize = Math.max(6.8, Math.min(12.2, minDim * 0.0132 * Math.pow(this.zoom, 0.72)));
    const particles = this.particles;
    const count = particles.length;
    const tTime = this.elapsedTime;
    const hasTilt = pose.tiltFactor > 0.0005;

    const wellX = POUR_ANCHORS.mateWell.x;
    const wellY = POUR_ANCHORS.mateWell.y;
    const wellZ = POUR_ANCHORS.mateWell.z;

    for (let i = 0; i < count; i++) {
      const p = particles[i];

      let localMorph: number;
      if (this.state === 'entering') {
        const raw = (stateElapsed - p.delay) / (enterDuration * 0.74);
        localMorph = easeInOutCubic(Math.max(0, Math.min(1, raw)));
      } else if (this.state === 'exiting') {
        const revDelay = (0.55 - Math.min(0.55, p.delay)) * 0.35;
        const raw = 1 - (stateElapsed - revDelay) / (exitDuration * 0.78);
        localMorph = easeInOutCubic(Math.max(0, Math.min(1, raw)));
      } else {
        localMorph = 1;
      }

      // Handle water stream & splash particles during cebar
      if (p.part === 'water') {
        if (!streamActive || this.state === 'exiting') {
          p.vis = 0;
          continue;
        }
        let wx: number, wy: number, wz: number;
        let wAlpha = 0;
        let wSize = baseGlyphSize;

        if (!p.waterIsSplash) {
          // Flowing gravity-curved stream from live tilted pico -> mate yerba well
          const u = (p.steamPhase + tTime * 2.15) % 1;
          if (u < streamTail || u > streamHead) {
            p.vis = 0;
            continue;
          }
          // True parabolic trajectory: gentle horizontal exit + quadratic gravity drop
          const spread = p.steamHeight * (0.4 + u * 0.9);
          const ang = p.steamRadius + tTime * 7;
          wx = spoutX + (wellX - spoutX) * u + Math.cos(ang) * spread;
          wz = spoutZ + (wellZ - spoutZ) * u + Math.sin(ang) * spread;
          wy = spoutY + (wellY - spoutY) * (0.24 * u + 0.76 * u * u);

          const edgeFade = smoothstep(0, 0.08, u) * smoothstep(1, 0.92, u);
          wAlpha = (0.72 + Math.sin(tTime * 16 + p.steamPhase * 20) * 0.18) * edgeFade;
          wSize = baseGlyphSize * (0.88 + (1 - u) * 0.18);
        } else {
          // Tiny sparkling espuma / hot splash droplets where the stream lands in the yerba
          if (streamHead < 0.88 || streamTail > 0.75) {
            p.vis = 0;
            continue;
          }
          const c = (p.steamPhase + tTime * 1.9) % 1;
          const a = p.steamPhase * Math.PI * 12 + tTime * 2.5;
          const rad = p.steamRadius * Math.pow(c, 0.65);
          const hop = Math.sin(c * Math.PI) * p.steamHeight;
          wx = wellX + Math.cos(a) * rad;
          wy = wellY + hop + 0.015;
          wz = wellZ + Math.sin(a) * rad;

          wAlpha = Math.sin(c * Math.PI) * 0.75 * (1 - streamTail);
          wSize = baseGlyphSize * (0.72 + Math.sin(c * Math.PI) * 0.25);
        }

        const rx = r0 * wx + r1 * wy + r2 * wz;
        const ry = r3 * wx + r4 * wy + r5 * wz;
        const rz = r6 * wx + r7 * wy + r8 * wz;
        const depth = camDist - rz;
        if (depth < 0.35) {
          p.vis = 0;
          continue;
        }
        const persp = fovScale / depth;
        p.px = cx + rx * persp;
        p.py = cy - ry * persp;
        p.pz = rz;
        p.depth = depth;

        // Occlude water if behind the mate/termo when viewed from behind
        const zbx = Math.max(0, Math.min(zw - 1, (p.px * sxScale) | 0));
        const zby = Math.max(0, Math.min(zh - 1, (p.py * syScale) | 0));
        if (depth > zbuf[zby * zw + zbx] + 0.08) {
          p.vis = 0;
          continue;
        }

        const depthScale = Math.max(0.68, Math.min(1.45, camDist / Math.max(1.2, depth)));
        p.renderSize = wSize * depthScale;
        p.renderAlpha = wAlpha;
        p.renderRow = ROW_WATER;
        p.vis = p.renderAlpha > 0.03 ? 1 : 0;
        continue;
      }

      // Compute 3D local position & normal
      let lx = p.tx;
      let ly = p.ty;
      let lz = p.tz;
      let lnx = p.nx;
      let lny = p.ny;
      let lnz = p.nz;
      let steamFade = 1;

      if (p.part === 'steam') {
        const isMateSteam = !p.isTermo;
        const boost = isMateSteam ? this.steamBoost : 0;
        const speed = 0.24 + boost * 0.16;
        const cycle = (p.steamPhase + tTime * speed) % 1;
        const rise = cycle * p.steamHeight * (1 + boost * 0.45);
        const curlAngle = cycle * Math.PI * 3.2 + p.steamPhase * Math.PI * 6;
        const spread = p.steamRadius * (0.25 + cycle * (0.95 + boost * 0.35));

        if (p.isTermo && hasTilt) {
          // Termo steam rises from the live tilted spout tip!
          lx = spoutX + Math.cos(curlAngle) * spread;
          ly = spoutY + 0.04 + rise;
          lz = spoutZ + Math.sin(curlAngle) * spread;
        } else {
          lx += Math.cos(curlAngle) * spread;
          ly += rise;
          lz += Math.sin(curlAngle) * spread;
        }
        const baseSteamPeak = 0.56 + boost * 0.32;
        steamFade = Math.sin(cycle * Math.PI) * baseSteamPeak * smoothstep(0.55, 1.0, localMorph);
      } else if (p.isTermo && hasTilt) {
        // Apply rigid-body 3D cebar tilt to every Termo particle & its normal!
        const dx = lx - pivX;
        const dy = ly - pivY;
        lx = pivX + pose.shiftX + dx * pose.cosT + dy * pose.sinT;
        ly = pivY + pose.shiftY - dx * pose.sinT + dy * pose.cosT;
        lz = lz + pose.shiftZ;

        const tnx = lnx * pose.cosT + lny * pose.sinT;
        const tny = -lnx * pose.sinT + lny * pose.cosT;
        lnx = tnx;
        lny = tny;
      }

      // Rotate 3D point & normal into camera space
      const rx = r0 * lx + r1 * ly + r2 * lz;
      const ry = r3 * lx + r4 * ly + r5 * lz;
      const rz = r6 * lx + r7 * ly + r8 * lz;

      const depth = camDist - rz;
      const persp = fovScale / Math.max(0.3, depth);
      const targetSx = cx + rx * persp;
      const targetSy = cy - ry * persp;

      const arcBell = Math.sin(localMorph * Math.PI);
      const sx = p.startX + (targetSx - p.startX) * localMorph + p.arcX * arcBell;
      const sy = p.startY + (targetSy - p.startY) * localMorph + p.arcY * arcBell;

      p.px = sx;
      p.py = sy;
      p.pz = rz;
      p.depth = depth;

      if (sx < -24 || sx > vw + 24 || sy < -24 || sy > vh + 24 || depth < 0.35) {
        p.vis = 0;
        continue;
      }

      const echoGate = p.isEcho ? smoothstep(0.05, 0.42, localMorph) : 1;
      if (echoGate <= 0.01) {
        p.vis = 0;
        continue;
      }

      const nnx = r0 * lnx + r1 * lny + r2 * lnz;
      const nny = r3 * lnx + r4 * lny + r5 * lnz;
      const nnz = r6 * lnx + r7 * lny + r8 * lnz;

      let occFactor = 1;
      if (p.part !== 'steam' && occlusionStrength > 0.01) {
        const zbx = Math.max(0, Math.min(zw - 1, (targetSx * sxScale) | 0));
        const zby = Math.max(0, Math.min(zh - 1, (targetSy * syScale) | 0));
        const zClosest = zbuf[zby * zw + zbx];
        const behindMesh = depth > zClosest + 0.092;
        const backFace = nnz < -0.15;

        if (behindMesh || backFace) {
          occFactor = 1 - occlusionStrength * 0.985;
        } else if (nnz < 0.04) {
          const edge = (nnz + 0.15) / 0.19;
          occFactor = 1 - occlusionStrength * (1 - edge) * 0.45;
        }
      }

      if (occFactor <= 0.025) {
        p.vis = 0;
        continue;
      }

      // 3D Lighting
      const ndotl1 = Math.max(0, nnx * l1x + nny * l1y + nnz * l1z);
      const ndotl2 = Math.max(0, nnx * l2x + nny * l2y + nnz * l2z);
      const isMetal =
        p.part === 'mate-virola' || p.part === 'mate-bombilla' || p.part === 'termo-metal';
      const shininess = isMetal ? 26 : 8;
      const ndoth = Math.max(0, nnx * hx + nny * hy + nnz * hz);
      const spec = Math.pow(ndoth, shininess) * (isMetal ? 0.92 : 0.24);
      const rim = Math.pow(1 - Math.max(0, nnz), 2.35);

      let sculptedAlpha: number;
      let sculptedSize: number;
      let sculptedRow = p.materialRow;

      if (p.part === 'steam') {
        sculptedAlpha = steamFade;
        sculptedSize = baseGlyphSize * (0.85 + Math.sin(tTime * 2 + p.steamPhase * 6) * 0.15);
        sculptedRow = ROW_DOM_INK;
      } else if (dark) {
        sculptedAlpha = Math.max(
          0.22,
          Math.min(1, 0.28 + ndotl1 * 0.62 + ndotl2 * 0.18 + rim * 0.30 + spec * 0.55 + p.detail)
        );
        sculptedSize = baseGlyphSize * (0.82 + ndotl1 * 0.24 + spec * 0.22 + rim * 0.12);
        if (isMetal && spec > 0.36) sculptedRow = ROW_DOM_INK;
      } else {
        const inkStrength =
          0.88 - ndotl1 * 0.32 + rim * 0.34 - spec * (isMetal ? 0.52 : 0.18) + p.detail;
        sculptedAlpha = Math.max(0.24, Math.min(0.98, inkStrength));
        sculptedSize = baseGlyphSize * (0.86 + (1 - ndotl1 * 0.34) * 0.22 + rim * 0.14 - spec * 0.12);
      }

      const depthScale = Math.max(0.68, Math.min(1.45, camDist / Math.max(1.2, depth)));
      const final3DSize = sculptedSize * depthScale;

      p.renderSize = p.startSize + (final3DSize - p.startSize) * localMorph;
      const baseAlpha = p.startAlpha + (sculptedAlpha - p.startAlpha) * localMorph;
      p.renderAlpha = baseAlpha * echoGate * occFactor;
      p.renderRow = localMorph > 0.42 ? sculptedRow : ROW_DOM_INK;
      p.vis = p.renderAlpha > 0.02 ? 1 : 0;
    }

    // 4. Depth-sort back-to-front
    this.sortOrder.sort((a, b) => particles[b].depth - particles[a].depth);

    // 5. Fast sprite-atlas batch draw
    const atlasCanvas = this.atlas.canvas;
    const cell = this.atlas.cellSize;
    const order = this.sortOrder;

    for (let k = 0; k < count; k++) {
      const p = particles[order[k]];
      if (!p.vis) continue;

      const drawDim = p.renderSize * 1.44;
      const half = drawDim * 0.5;
      ctx.globalAlpha = p.renderAlpha;
      ctx.drawImage(
        atlasCanvas,
        p.glyphIndex * cell,
        p.renderRow * cell,
        cell,
        cell,
        p.px - half,
        p.py - half,
        drawDim,
        drawDim
      );
    }

    ctx.globalAlpha = 1;

    // Hide underlying DOM ONLY after the very first frame has painted identically on top
    if (!this.pageHidden && this.pageContainer && !this.pageContainer.hasAttribute('data-mate-overlay')) {
      this.pageHidden = true;
      this.pageContainer.style.transition = 'none';
      this.pageContainer.style.opacity = '0';
      this.pageContainer.style.pointerEvents = 'none';
    }

    if (shouldBeginCleanup) {
      this.beginSeamlessCleanup();
      return;
    }

    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private drawGroundShadow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camDist: number,
    fovScale: number,
    dark: boolean,
    intensity: number,
    pose: TermoPose
  ): void {
    const r = this.rot;
    const termoLift = pose.tiltFactor;
    const shadows = [
      {
        x: -0.55 + pose.shiftX * 0.6,
        y: -1.18,
        z: -0.04 + pose.shiftZ * 0.6,
        rad: 0.44 * (1 + termoLift * 0.25),
        alphaMult: 1 - termoLift * 0.72,
      },
      {
        x: 0.54,
        y: -1.18,
        z: 0.08,
        rad: 0.52,
        alphaMult: 1,
      },
    ];

    for (const sh of shadows) {
      if (sh.alphaMult <= 0.02) continue;
      const rx = r[0] * sh.x + r[1] * sh.y + r[2] * sh.z;
      const ry = r[3] * sh.x + r[4] * sh.y + r[5] * sh.z;
      const rz = r[6] * sh.x + r[7] * sh.y + r[8] * sh.z;
      const depth = camDist - rz;
      if (depth < 0.5) continue;

      const persp = fovScale / depth;
      const sx = cx + rx * persp;
      const sy = cy - ry * persp;
      const radX = sh.rad * persp;
      const radY = Math.max(radX * 0.16, radX * Math.abs(r[7]) * 0.9 + radX * 0.18);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(1, radY / Math.max(1, radX));
      const grad = ctx.createRadialGradient(0, 0, radX * 0.1, 0, 0, radX);
      const peakAlpha = (dark ? 0.36 : 0.085) * intensity * sh.alphaMult;
      grad.addColorStop(0, dark ? `rgba(0,0,0,${peakAlpha})` : `rgba(17,17,17,${peakAlpha})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, radX, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

let singleton: Mate3DExperience | null = null;

export function launchMate3D(triggerEl?: HTMLElement | null): void {
  if (!singleton) {
    singleton = new Mate3DExperience();
  }
  singleton.launch(triggerEl);
}
