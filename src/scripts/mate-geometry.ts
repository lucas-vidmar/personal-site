export type MatePart =
  | 'termo-body'
  | 'termo-metal'
  | 'termo-handle'
  | 'termo-spout'
  | 'mate-gourd'
  | 'mate-virola'
  | 'mate-yerba'
  | 'mate-bombilla'
  | 'steam'
  | 'water';

export function isTermoPart(part: MatePart): boolean {
  return (
    part === 'termo-body' ||
    part === 'termo-metal' ||
    part === 'termo-handle' ||
    part === 'termo-spout'
  );
}

export const POUR_ANCHORS = {
  termoPivot: { x: -0.55, y: -0.05, z: -0.04 },
  spoutTip: { x: -0.55 + 0.26, y: -1.16 + 2.305, z: -0.04 },
  mateWell: { x: 0.54 + 0.05, y: -1.16 + 1.045, z: 0.08 + 0.02 },
} as const;

export interface SurfacePoint {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  part: MatePart;
  /** Slight per-point organic/detail luminance bias (-0.15..0.15) */
  detail: number;
  /** For steam particles: base anchor & phase */
  steamPhase?: number;
  steamHeight?: number;
  steamRadius?: number;
}

export interface MeshGeometry {
  /** Flat xyz vertex buffer: [x0, y0, z0, x1, y1, z1, ...] */
  vertices: Float32Array;
  /** 1 if vertex belongs to the Termo (moves during cebar animation), 0 otherwise */
  vertexIsTermo: Uint8Array;
  /** Flat triangle index triples: [i0, i1, i2, ...] */
  indices: Uint32Array;
  /** All surface sample points for characters */
  points: SurfacePoint[];
}

interface ProfileNode {
  r: number;
  y: number;
  part: MatePart;
  /** Optional relative point density multiplier for small/detailed regions */
  density?: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Deterministic pseudo-random generator (mulberry32) so the sculpture is crisp & reproducible */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class GeometryBuilder {
  private verts: number[] = [];
  private vertTermoFlags: number[] = [];
  private tris: number[] = [];
  private pts: SurfacePoint[] = [];
  private rng = createRng(20260709);
  private currentIsTermo = 0;

  setTermoGroup(flag: boolean): void {
    this.currentIsTermo = flag ? 1 : 0;
  }

  addVertex(x: number, y: number, z: number): number {
    const idx = this.verts.length / 3;
    this.verts.push(x, y, z);
    this.vertTermoFlags.push(this.currentIsTermo);
    return idx;
  }

  addTriangle(a: number, b: number, c: number): void {
    this.tris.push(a, b, c);
  }

  addPoint(pt: SurfacePoint): void {
    this.pts.push(pt);
  }

  /**
   * Builds a surface of revolution (lathe) around (cx, cz).
   * Generates both occlusion mesh triangles and evenly distributed character points.
   */
  addLathe(
    cx: number,
    cz: number,
    profile: ProfileNode[],
    meshSegments: number,
    targetPoints: number,
    detailFn?: (angle: number, y: number, part: MatePart) => number
  ): void {
    const n = profile.length;
    if (n < 2) return;

    // 1. Build occlusion triangle mesh
    const rings: number[][] = [];
    for (let i = 0; i < n; i++) {
      const { r, y } = profile[i];
      const ring: number[] = [];
      if (r <= 1e-4) {
        const centerIdx = this.addVertex(cx, y, cz);
        for (let s = 0; s < meshSegments; s++) ring.push(centerIdx);
      } else {
        for (let s = 0; s < meshSegments; s++) {
          const theta = (s / meshSegments) * Math.PI * 2;
          ring.push(this.addVertex(cx + r * Math.cos(theta), y, cz + r * Math.sin(theta)));
        }
      }
      rings.push(ring);
    }

    for (let i = 0; i < n - 1; i++) {
      const rA = rings[i];
      const rB = rings[i + 1];
      const degA = profile[i].r <= 1e-4;
      const degB = profile[i + 1].r <= 1e-4;
      if (degA && degB) continue;

      for (let s = 0; s < meshSegments; s++) {
        const sNext = (s + 1) % meshSegments;
        if (degA) {
          this.addTriangle(rA[0], rB[sNext], rB[s]);
        } else if (degB) {
          this.addTriangle(rA[s], rA[sNext], rB[0]);
        } else {
          this.addTriangle(rA[s], rA[sNext], rB[sNext]);
          this.addTriangle(rA[s], rB[sNext], rB[s]);
        }
      }
    }

    // 2. Compute weighted surface area per frustum segment for uniform character distribution
    const segWeights: number[] = [];
    let totalWeight = 0;
    for (let i = 0; i < n - 1; i++) {
      const p0 = profile[i];
      const p1 = profile[i + 1];
      const dr = p1.r - p0.r;
      const dy = p1.y - p0.y;
      const slant = Math.hypot(dr, dy);
      const area = Math.PI * (p0.r + p1.r) * slant;
      const density = ((p0.density ?? 1) + (p1.density ?? 1)) * 0.5;
      const w = area * density;
      segWeights.push(w);
      totalWeight += w;
    }

    if (totalWeight <= 1e-6 || targetPoints <= 0) return;

    // 3. Distribute clean brick-staggered rows of characters along each segment
    let sampleIndex = 0;

    for (let i = 0; i < n - 1; i++) {
      const w = segWeights[i];
      if (w <= 1e-6) continue;
      const count = Math.max(1, Math.round((w / totalWeight) * targetPoints));
      const p0 = profile[i];
      const p1 = profile[i + 1];
      const dr = p1.r - p0.r;
      const dy = p1.y - p0.y;
      const segPart = p1.part;

      const slant = Math.hypot(dr, dy);
      const avgR = Math.max(0.03, (p0.r + p1.r) * 0.5);
      const circumference = 2 * Math.PI * avgR;
      const rows = Math.max(1, Math.round(Math.sqrt((count * slant) / Math.max(0.05, circumference))));

      let emitted = 0;
      for (let row = 0; row < rows; row++) {
        const t = (row + 0.5) / rows;
        const r = p0.r + dr * t;
        const rowShare =
          rows === 1
            ? count
            : Math.max(1, Math.round(((r / Math.max(0.01, avgR)) * count) / rows));
        const cols =
          row === rows - 1
            ? Math.max(1, count - emitted)
            : Math.min(rowShare, Math.max(1, count - emitted));
        emitted += cols;

        const rowOffset = (row % 2) * 0.5;
        for (let col = 0; col < cols; col++) {
          const jitterA = (this.rng() - 0.5) * (0.14 / Math.max(1, cols));
          const jitterT = (this.rng() - 0.5) * (0.12 / Math.max(1, rows));
          const tClamped = Math.max(0, Math.min(1, t + jitterT));
          const rr = p0.r + dr * tClamped;
          const yy = p0.y + dy * tClamped;
          const theta = ((col + rowOffset) / cols + jitterA) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);

          // Exact outward normal for profile moving upward: (dy*cos, -dr, dy*sin)
          const norm = normalize3(dy * cosT, -dr, dy * sinT);
          const detail = detailFn ? detailFn(theta, yy, segPart) : (this.rng() - 0.5) * 0.06;

          this.addPoint({
            x: cx + rr * cosT,
            y: yy,
            z: cz + rr * sinT,
            nx: norm.x,
            ny: norm.y,
            nz: norm.z,
            part: segPart,
            detail,
          });
          sampleIndex++;
        }
      }
    }
    void sampleIndex;
  }

  /**
   * Builds a swept 3D tube along a polyline with optional elliptical cross-section.
   * Used for the Termo handle, curved Bombilla, and Pico Cebador spout.
   */
  addTube(
    path: { pos: Vec3; rx: number; rz: number }[],
    radialSegments: number,
    part: MatePart,
    targetPoints: number,
    capStart = true,
    capEnd = true
  ): void {
    const m = path.length;
    if (m < 2) return;

    const tangents: Vec3[] = [];
    for (let i = 0; i < m; i++) {
      const prev = path[Math.max(0, i - 1)].pos;
      const next = path[Math.min(m - 1, i + 1)].pos;
      tangents.push(normalize3(next.x - prev.x, next.y - prev.y, next.z - prev.z));
    }

    const framesB1: Vec3[] = [];
    const framesB2: Vec3[] = [];

    const t0 = tangents[0];
    const ref: Vec3 = Math.abs(t0.z) < 0.85 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    const initCross = cross3(t0, ref);
    let b1 = normalize3(initCross.x, initCross.y, initCross.z);
    const initB2 = cross3(t0, b1);
    let b2 = normalize3(initB2.x, initB2.y, initB2.z);

    for (let i = 0; i < m; i++) {
      const ti = tangents[i];
      if (i > 0) {
        const dot = b1.x * ti.x + b1.y * ti.y + b1.z * ti.z;
        b1 = normalize3(b1.x - dot * ti.x, b1.y - dot * ti.y, b1.z - dot * ti.z);
        const c = cross3(ti, b1);
        b2 = normalize3(c.x, c.y, c.z);
      }
      framesB1.push(b1);
      framesB2.push(b2);
    }

    // 1. Mesh rings
    const rings: number[][] = [];
    for (let i = 0; i < m; i++) {
      const { pos, rx, rz } = path[i];
      const u = framesB1[i];
      const v = framesB2[i];
      const ring: number[] = [];
      for (let s = 0; s < radialSegments; s++) {
        const phi = (s / radialSegments) * Math.PI * 2;
        const cp = Math.cos(phi);
        const sp = Math.sin(phi);
        ring.push(
          this.addVertex(
            pos.x + (rx * cp * u.x + rz * sp * v.x),
            pos.y + (rx * cp * u.y + rz * sp * v.y),
            pos.z + (rx * cp * u.z + rz * sp * v.z)
          )
        );
      }
      rings.push(ring);
    }

    for (let i = 0; i < m - 1; i++) {
      for (let s = 0; s < radialSegments; s++) {
        const sNext = (s + 1) % radialSegments;
        this.addTriangle(rings[i][s], rings[i + 1][s], rings[i + 1][sNext]);
        this.addTriangle(rings[i][s], rings[i + 1][sNext], rings[i][sNext]);
      }
    }

    if (capStart) {
      const cIdx = this.addVertex(path[0].pos.x, path[0].pos.y, path[0].pos.z);
      for (let s = 0; s < radialSegments; s++) {
        const sNext = (s + 1) % radialSegments;
        this.addTriangle(cIdx, rings[0][sNext], rings[0][s]);
      }
    }
    if (capEnd) {
      const last = m - 1;
      const cIdx = this.addVertex(path[last].pos.x, path[last].pos.y, path[last].pos.z);
      for (let s = 0; s < radialSegments; s++) {
        const sNext = (s + 1) % radialSegments;
        this.addTriangle(cIdx, rings[last][s], rings[last][sNext]);
      }
    }

    // 2. Surface points along the tube
    const segLengths: number[] = [];
    let totalLen = 0;
    for (let i = 0; i < m - 1; i++) {
      const a = path[i].pos;
      const b = path[i + 1].pos;
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const perim = Math.PI * (path[i].rx + path[i].rz + path[i + 1].rx + path[i + 1].rz) * 0.5;
      const area = len * perim;
      segLengths.push(area);
      totalLen += area;
    }

    if (totalLen <= 1e-6) return;

    for (let i = 0; i < m - 1; i++) {
      const count = Math.max(2, Math.round((segLengths[i] / totalLen) * targetPoints));
      const a = path[i];
      const b = path[i + 1];
      const uA = framesB1[i];
      const vA = framesB2[i];
      const uB = framesB1[i + 1];
      const vB = framesB2[i + 1];

      const cols = Math.max(5, Math.min(11, Math.round(Math.sqrt(count * 2.0))));
      const rows = Math.max(1, Math.round(count / cols));

      for (let row = 0; row < rows; row++) {
        const t = (row + 0.5) / rows;
        const px = a.pos.x + (b.pos.x - a.pos.x) * t;
        const py = a.pos.y + (b.pos.y - a.pos.y) * t;
        const pz = a.pos.z + (b.pos.z - a.pos.z) * t;
        const rx = a.rx + (b.rx - a.rx) * t;
        const rz = a.rz + (b.rz - a.rz) * t;
        const u = normalize3(uA.x + (uB.x - uA.x) * t, uA.y + (uB.y - uA.y) * t, uA.z + (uB.z - uA.z) * t);
        const v = normalize3(vA.x + (vB.x - vA.x) * t, vA.y + (vB.y - vA.y) * t, vA.z + (vB.z - vA.z) * t);

        for (let col = 0; col < cols; col++) {
          const phi = ((col + (row % 2) * 0.5) / cols + (this.rng() - 0.5) * 0.03) * Math.PI * 2;
          const cp = Math.cos(phi);
          const sp = Math.sin(phi);
          const x = px + rx * cp * u.x + rz * sp * v.x;
          const y = py + rx * cp * u.y + rz * sp * v.y;
          const z = pz + rx * cp * u.z + rz * sp * v.z;
          const invRx = 1 / Math.max(0.005, rx);
          const invRz = 1 / Math.max(0.005, rz);
          const norm = normalize3(
            cp * invRx * u.x + sp * invRz * v.x,
            cp * invRx * u.y + sp * invRz * v.y,
            cp * invRx * u.z + sp * invRz * v.z
          );
          this.addPoint({
            x,
            y,
            z,
            nx: norm.x,
            ny: norm.y,
            nz: norm.z,
            part,
            detail: (this.rng() - 0.5) * 0.06,
          });
        }
      }
    }
  }

  /**
   * Builds the textured asymmetric yerba mate montañita inside the mate rim.
   */
  addYerbaMound(cx: number, cz: number, radius: number, baseY: number, targetPoints: number): void {
    const heightAt = (lx: number, lz: number): number => {
      const rNorm = Math.min(1, Math.hypot(lx, lz) / radius);
      // Classic montañita: piled high on the -X / -Z side, scooped into a well on the +X side where the bombilla enters
      const slope = -lx * 0.25 - lz * 0.05;
      const dome = (1 - rNorm * rNorm) * 0.09;
      const dxWell = lx - 0.16;
      const dzWell = lz - 0.03;
      const wellDist2 = dxWell * dxWell + dzWell * dzWell;
      const well = -0.10 * Math.exp(-wellDist2 / 0.028);
      const grain =
        Math.sin(lx * 26 + lz * 19) * 0.012 +
        Math.cos(lx * 39 - lz * 31) * 0.008;
      const edgeTuck = Math.pow(rNorm, 3.2) * -0.065;
      return baseY + slope + dome + well + grain + edgeTuck;
    };

    const normalAt = (lx: number, lz: number): Vec3 => {
      const eps = 0.012;
      const hx = (heightAt(lx + eps, lz) - heightAt(lx - eps, lz)) / (2 * eps);
      const hz = (heightAt(lx, lz + eps) - heightAt(lx, lz - eps)) / (2 * eps);
      return normalize3(-hx, 1, -hz);
    };

    const ringsCount = 5;
    const segs = 20;
    const centerIdx = this.addVertex(cx, heightAt(0, 0), cz);
    const gridRings: number[][] = [];
    for (let ri = 1; ri <= ringsCount; ri++) {
      const r = (ri / ringsCount) * radius;
      const ring: number[] = [];
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const lx = r * Math.cos(theta);
        const lz = r * Math.sin(theta);
        ring.push(this.addVertex(cx + lx, heightAt(lx, lz), cz + lz));
      }
      gridRings.push(ring);
    }

    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      this.addTriangle(centerIdx, gridRings[0][sNext], gridRings[0][s]);
    }
    for (let ri = 0; ri < ringsCount - 1; ri++) {
      for (let s = 0; s < segs; s++) {
        const sNext = (s + 1) % segs;
        this.addTriangle(gridRings[ri][s], gridRings[ri][sNext], gridRings[ri + 1][sNext]);
        this.addTriangle(gridRings[ri][s], gridRings[ri + 1][sNext], gridRings[ri + 1][s]);
      }
    }

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < targetPoints; i++) {
      const r = radius * 0.96 * Math.sqrt((i + 0.5) / targetPoints);
      const theta = i * goldenAngle + (this.rng() - 0.5) * 0.12;
      const lx = r * Math.cos(theta);
      const lz = r * Math.sin(theta);
      const y = heightAt(lx, lz);
      const n = normalAt(lx, lz);
      this.addPoint({
        x: cx + lx,
        y,
        z: cz + lz,
        nx: n.x,
        ny: n.y,
        nz: n.z,
        part: 'mate-yerba',
        detail: (this.rng() - 0.5) * 0.22,
      });
    }
  }

  /**
   * Subtle animated rising steam wisps hovering above the mate & termo spout.
   */
  addSteam(originX: number, originY: number, originZ: number, count: number, maxHeight: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const phase = i / count;
      this.addPoint({
        x: originX,
        y: originY,
        z: originZ,
        nx: 0,
        ny: 0.4,
        nz: 0.9,
        part: 'steam',
        detail: (this.rng() - 0.5) * 0.1,
        steamPhase: phase,
        steamHeight: maxHeight * (0.75 + this.rng() * 0.4),
        steamRadius: spread * (0.45 + this.rng() * 0.75),
      });
    }
  }

  build(): MeshGeometry {
    return {
      vertices: new Float32Array(this.verts),
      vertexIsTermo: new Uint8Array(this.vertTermoFlags),
      indices: new Uint32Array(this.tris),
      points: this.pts,
    };
  }
}

/**
 * Generates the complete 3D Super Mate & Termo model:
 * - Left: Sleek 1L Classic Argentine Stanley-style Termo with vertical side handle,
 *         stainless base & shoulder collars, and compact tapón/pico cebador
 * - Right: Classic Argentine Mate Imperial / Camionero with silver virola,
 *          sculpted yerba montañita, and curved alpaca bombilla
 * - Subtle animated steam rising from the mate and termo
 */
export function buildMateAndTermoGeometry(densityScale = 1): MeshGeometry {
  const b = new GeometryBuilder();
  const s = Math.max(0.58, Math.min(1.25, densityScale));

  const GROUND_Y = -1.16;

  // =========================================================================
  // 1. TERMO (Left: true 1L Stanley Classic proportions — tall & sleek!)
  // =========================================================================
  b.setTermoGroup(true);
  const termoX = -0.55;
  const termoZ = -0.04;

  const termoProfile: ProfileNode[] = [
    // Closed flat stainless base
    { r: 0.0, y: GROUND_Y, part: 'termo-metal', density: 0.65 },
    { r: 0.21, y: GROUND_Y, part: 'termo-metal', density: 0.7 },
    { r: 0.30, y: GROUND_Y + 0.012, part: 'termo-metal', density: 0.9 },
    // Brushed steel lower band
    { r: 0.334, y: GROUND_Y + 0.048, part: 'termo-metal', density: 1.05 },
    { r: 0.340, y: GROUND_Y + 0.135, part: 'termo-metal', density: 1.05 },
    // Crisp groove into painted hammertone cylinder
    { r: 0.330, y: GROUND_Y + 0.155, part: 'termo-body', density: 1.05 },
    // Sleek tall cylindrical body (classic 1L proportions)
    { r: 0.342, y: GROUND_Y + 0.185, part: 'termo-body', density: 1.05 },
    { r: 0.342, y: GROUND_Y + 0.68, part: 'termo-body', density: 1.05 },
    { r: 0.342, y: GROUND_Y + 1.18, part: 'termo-body', density: 1.05 },
    { r: 0.342, y: GROUND_Y + 1.66, part: 'termo-body', density: 1.05 },
    // Iconic Stanley raised upper bead ring
    { r: 0.352, y: GROUND_Y + 1.70, part: 'termo-metal', density: 1.2 },
    { r: 0.338, y: GROUND_Y + 1.735, part: 'termo-body', density: 1.05 },
    // Tapered conical shoulder
    { r: 0.306, y: GROUND_Y + 1.84, part: 'termo-body', density: 1.05 },
    { r: 0.254, y: GROUND_Y + 1.94, part: 'termo-body', density: 1.1 },
    // Stainless neck collar
    { r: 0.222, y: GROUND_Y + 2.00, part: 'termo-metal', density: 1.2 },
    { r: 0.214, y: GROUND_Y + 2.04, part: 'termo-metal', density: 1.2 },
    { r: 0.220, y: GROUND_Y + 2.11, part: 'termo-metal', density: 1.25 },
    // Tapón cebador (compact cylindrical pouring stopper)
    { r: 0.194, y: GROUND_Y + 2.13, part: 'termo-spout', density: 1.15 },
    { r: 0.192, y: GROUND_Y + 2.27, part: 'termo-spout', density: 1.15 },
    { r: 0.184, y: GROUND_Y + 2.33, part: 'termo-spout', density: 1.15 },
    { r: 0.152, y: GROUND_Y + 2.36, part: 'termo-spout', density: 1.05 },
    { r: 0.0, y: GROUND_Y + 2.368, part: 'termo-spout', density: 0.85 },
  ];

  b.addLathe(termoX, termoZ, termoProfile, 26, Math.round(1380 * s), (angle, y, part) => {
    if (part === 'termo-body') {
      // Subtle vertical metallic sheen & Stanley emblem waist accent
      const flute = Math.sin(angle * 10) * 0.035;
      const band = Math.abs(y - (GROUND_Y + 0.98)) < 0.055 ? 0.08 : 0;
      return flute + band;
    }
    if (part === 'termo-metal') {
      return 0.08;
    }
    return 0;
  });

  // Compact Pico Cebador lip (subtle precision pouring spout on top of stopper toward the mate)
  const spoutBaseY = GROUND_Y + 2.22;
  b.addTube(
    [
      { pos: { x: termoX + 0.11, y: spoutBaseY, z: termoZ }, rx: 0.044, rz: 0.050 },
      { pos: { x: termoX + 0.19, y: spoutBaseY + 0.045, z: termoZ }, rx: 0.034, rz: 0.042 },
      { pos: { x: termoX + 0.255, y: spoutBaseY + 0.082, z: termoZ }, rx: 0.024, rz: 0.034 },
    ],
    10,
    'termo-spout',
    Math.round(52 * s),
    false,
    true
  );

  // Iconic Classic Stanley Side Handle (crisp sturdy D-handle on the outer left side)
  b.addTube(
    [
      { pos: { x: termoX - 0.31, y: GROUND_Y + 1.54, z: termoZ }, rx: 0.048, rz: 0.064 },
      { pos: { x: termoX - 0.51, y: GROUND_Y + 1.53, z: termoZ }, rx: 0.044, rz: 0.060 },
      { pos: { x: termoX - 0.58, y: GROUND_Y + 1.44, z: termoZ }, rx: 0.042, rz: 0.058 },
      { pos: { x: termoX - 0.59, y: GROUND_Y + 1.05, z: termoZ }, rx: 0.042, rz: 0.058 },
      { pos: { x: termoX - 0.59, y: GROUND_Y + 0.66, z: termoZ }, rx: 0.042, rz: 0.058 },
      { pos: { x: termoX - 0.57, y: GROUND_Y + 0.54, z: termoZ }, rx: 0.044, rz: 0.060 },
      { pos: { x: termoX - 0.49, y: GROUND_Y + 0.48, z: termoZ }, rx: 0.046, rz: 0.062 },
      { pos: { x: termoX - 0.31, y: GROUND_Y + 0.47, z: termoZ }, rx: 0.048, rz: 0.064 },
    ],
    10,
    'termo-handle',
    Math.round(240 * s),
    false,
    false
  );

  // =========================================================================
  // 2. SUPER MATE (Right: iconic Argentine Mate Imperial / Camionero)
  // =========================================================================
  b.setTermoGroup(false);
  const mateX = 0.54;
  const mateZ = 0.08;

  const mateProfile: ProfileNode[] = [
    // Closed flat base (patitas / base ring)
    { r: 0.0, y: GROUND_Y, part: 'mate-gourd', density: 0.6 },
    { r: 0.22, y: GROUND_Y, part: 'mate-gourd', density: 0.75 },
    { r: 0.29, y: GROUND_Y + 0.018, part: 'mate-gourd', density: 0.95 },
    // Sturdy lower foot & waist
    { r: 0.305, y: GROUND_Y + 0.075, part: 'mate-gourd', density: 1.0 },
    { r: 0.255, y: GROUND_Y + 0.13, part: 'mate-gourd', density: 1.05 },
    // Lush full-bellied calabaza gourd curve
    { r: 0.37, y: GROUND_Y + 0.22, part: 'mate-gourd', density: 1.08 },
    { r: 0.485, y: GROUND_Y + 0.38, part: 'mate-gourd', density: 1.1 },
    { r: 0.535, y: GROUND_Y + 0.56, part: 'mate-gourd', density: 1.1 },
    { r: 0.520, y: GROUND_Y + 0.73, part: 'mate-gourd', density: 1.1 },
    { r: 0.468, y: GROUND_Y + 0.87, part: 'mate-gourd', density: 1.1 },
    { r: 0.428, y: GROUND_Y + 0.955, part: 'mate-gourd', density: 1.12 },
    // Gleaming Alpaca Virola (silver collar rim!)
    { r: 0.448, y: GROUND_Y + 0.975, part: 'mate-virola', density: 1.3 },
    { r: 0.474, y: GROUND_Y + 1.065, part: 'mate-virola', density: 1.35 },
    { r: 0.482, y: GROUND_Y + 1.14, part: 'mate-virola', density: 1.4 },
    // Smooth rolled top lip
    { r: 0.456, y: GROUND_Y + 1.17, part: 'mate-virola', density: 1.35 },
    { r: 0.420, y: GROUND_Y + 1.15, part: 'mate-virola', density: 1.15 },
    { r: 0.400, y: GROUND_Y + 1.05, part: 'mate-virola', density: 0.75 },
  ];

  b.addLathe(mateX, mateZ, mateProfile, 26, Math.round(1080 * s), (angle, y, part) => {
    if (part === 'mate-gourd') {
      // Subtle 4-panel leather stitching seams on the camionero/imperial gourd
      const seam = Math.pow(Math.abs(Math.sin(angle * 2)), 14) * -0.14;
      const organic = Math.sin(angle * 5 + y * 4) * 0.03;
      return seam + organic;
    }
    if (part === 'mate-virola') {
      return Math.sin(angle * 16) * 0.06 + 0.08;
    }
    return 0;
  });

  // Sculpted Yerba Mate Montañita inside the virola
  b.addYerbaMound(mateX, mateZ, 0.41, GROUND_Y + 1.07, Math.round(320 * s));

  // =========================================================================
  // 3. BOMBILLA (Curved alpaca straw with cooling ring & flattened pico)
  // =========================================================================
  const bStartY = GROUND_Y + 1.00;
  b.addTube(
    [
      { pos: { x: mateX + 0.13, y: bStartY, z: mateZ + 0.02 }, rx: 0.032, rz: 0.032 },
      { pos: { x: mateX + 0.21, y: bStartY + 0.17, z: mateZ + 0.035 }, rx: 0.032, rz: 0.032 },
      { pos: { x: mateX + 0.29, y: bStartY + 0.34, z: mateZ + 0.05 }, rx: 0.033, rz: 0.033 },
      // Anillo disipador (classic decorative cooling ring on the stem)
      { pos: { x: mateX + 0.33, y: bStartY + 0.42, z: mateZ + 0.058 }, rx: 0.052, rz: 0.052 },
      { pos: { x: mateX + 0.355, y: bStartY + 0.47, z: mateZ + 0.062 }, rx: 0.033, rz: 0.033 },
      // Upper stem curving smoothly into the flattened oval pico (mouthpiece)
      { pos: { x: mateX + 0.42, y: bStartY + 0.60, z: mateZ + 0.075 }, rx: 0.030, rz: 0.037 },
      { pos: { x: mateX + 0.50, y: bStartY + 0.71, z: mateZ + 0.088 }, rx: 0.024, rz: 0.045 },
      { pos: { x: mateX + 0.60, y: bStartY + 0.77, z: mateZ + 0.098 }, rx: 0.019, rz: 0.052 },
      { pos: { x: mateX + 0.66, y: bStartY + 0.79, z: mateZ + 0.104 }, rx: 0.016, rz: 0.050 },
    ],
    10,
    'mate-bombilla',
    Math.round(175 * s),
    false,
    true
  );

  // =========================================================================
  // 4. RISING STEAM WISPS (Vaporcito caliente from the mate & termo)
  // =========================================================================
  b.addSteam(mateX - 0.05, GROUND_Y + 1.21, mateZ, Math.round(44 * s), 0.70, 0.17);
  b.addSteam(termoX + 0.25, spoutBaseY + 0.14, termoZ, Math.round(20 * s), 0.42, 0.08);

  return b.build();
}
