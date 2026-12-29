import { MapData, RoadSegment, SurfaceType } from '../types';

interface SegmentRef {
  road: RoadSegment;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  lenSq: number;
  halfW: number;
  surface: SurfaceType;
}

export interface GroundSample {
  height: number;       // local Y in meters (above baseElevation)
  altitudeM: number;    // real meters above sea level (msnm)
  normalX: number;
  normalY: number;
  normalZ: number;
  surface: SurfaceType;
  roadName: string;
  distToRoad: number;
}

const CELL_SIZE = 60;

export class TerrainSystem {
  public readonly data: MapData;
  private readonly cols: number;
  private readonly rows: number;
  private readonly xMin: number;
  private readonly xMax: number;
  private readonly zMin: number;
  private readonly zMax: number;
  private readonly baseElev: number;
  private readonly grid: Float32Array;
  private readonly segGrid: Map<string, SegmentRef[]> = new Map();

  constructor(data: MapData) {
    this.data = data;
    this.cols = data.meta.cols;
    this.rows = data.meta.rows;
    this.xMin = data.meta.xMin;
    this.xMax = data.meta.xMax;
    this.zMin = data.meta.zMin;
    this.zMax = data.meta.zMax;
    this.baseElev = data.meta.baseElevation;

    // Single light smoothing pass preserves the real 278m Andean mountain & Yambo canyon relief
    // while removing raw pixel stair-stepping on road physics
    const raw = new Float32Array(this.rows * this.cols);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        raw[r * this.cols + c] = data.elevations[r][c] - this.baseElev;
      }
    }

    const smoothed = new Float32Array(this.rows * this.cols);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        let sum = 0;
        let wsum = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = Math.min(this.rows - 1, Math.max(0, r + dr));
          for (let dc = -1; dc <= 1; dc++) {
            const cc = Math.min(this.cols - 1, Math.max(0, c + dc));
            const w = dr === 0 && dc === 0 ? 6 : dr === 0 || dc === 0 ? 2 : 1;
            sum += raw[rr * this.cols + cc] * w;
            wsum += w;
          }
        }
        smoothed[r * this.cols + c] = sum / wsum;
      }
    }
    this.grid = smoothed;

    this.buildRoadSpatialHash();
  }

  private classifySurface(road: RoadSegment): SurfaceType {
    const s = (road.surface || '').toLowerCase();
    if (s.includes('asphalt') || s.includes('paved') || s.includes('concrete')) return 'asphalt';
    if (s.includes('gravel') || s.includes('dirt') || s.includes('unpaved') || s.includes('earth')) return 'gravel';
    if (s.includes('cobble') || s.includes('rural') || s.includes('paving')) return 'rural';
    if (road.type === 'trunk' || road.type === 'primary' || road.type === 'secondary' || road.type === 'tertiary') {
      return 'asphalt';
    }
    if (road.type === 'track') return 'gravel';
    return 'rural';
  }

  private buildRoadSpatialHash(): void {
    for (const road of this.data.roads) {
      const surface = this.classifySurface(road);
      const halfW = road.width * 0.5;
      const pts = road.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 0.01) continue;

        const ref: SegmentRef = { road, x0, z0, x1, z1, lenSq, halfW, surface };
        const minCx = Math.floor((Math.min(x0, x1) - halfW - 6) / CELL_SIZE);
        const maxCx = Math.floor((Math.max(x0, x1) + halfW + 6) / CELL_SIZE);
        const minCz = Math.floor((Math.min(z0, z1) - halfW - 6) / CELL_SIZE);
        const maxCz = Math.floor((Math.max(z0, z1) + halfW + 6) / CELL_SIZE);

        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = `${cx},${cz}`;
            let list = this.segGrid.get(key);
            if (!list) {
              list = [];
              this.segGrid.set(key, list);
            }
            list.push(ref);
          }
        }
      }
    }
  }

  public getHeightAt(x: number, z: number): number {
    const u = (x - this.xMin) / (this.xMax - this.xMin);
    const v = (z - this.zMin) / (this.zMax - this.zMin);
    const cu = Math.min(1, Math.max(0, u)) * (this.cols - 1);
    const cv = Math.min(1, Math.max(0, v)) * (this.rows - 1);

    const c0 = Math.floor(cu);
    const r0 = Math.floor(cv);
    const c1 = Math.min(this.cols - 1, c0 + 1);
    const r1 = Math.min(this.rows - 1, r0 + 1);

    const tx = cu - c0;
    const tz = cv - r0;

    // Smoothstep Hermite blend for C1-continuous slopes
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);

    const h00 = this.grid[r0 * this.cols + c0];
    const h10 = this.grid[r0 * this.cols + c1];
    const h01 = this.grid[r1 * this.cols + c0];
    const h11 = this.grid[r1 * this.cols + c1];

    const h0 = h00 + (h10 - h00) * sx;
    const h1 = h01 + (h11 - h01) * sx;
    return h0 + (h1 - h0) * sz;
  }

  public sampleGround(x: number, z: number): GroundSample {
    const h = this.getHeightAt(x, z);
    const eps = 2.0;
    const hx1 = this.getHeightAt(x + eps, z);
    const hx0 = this.getHeightAt(x - eps, z);
    const hz1 = this.getHeightAt(x, z + eps);
    const hz0 = this.getHeightAt(x, z - eps);

    const dhdx = (hx1 - hx0) / (2 * eps);
    const dhdz = (hz1 - hz0) / (2 * eps);
    const invLen = 1 / Math.hypot(-dhdx, 1, -dhdz);

    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const list = this.segGrid.get(`${cx},${cz}`);

    let bestDist = Infinity;
    let surface: SurfaceType = 'offroad';
    let roadName = 'Campo / Salcedo';

    if (list) {
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const t = Math.max(0, Math.min(1, ((x - s.x0) * (s.x1 - s.x0) + (z - s.z0) * (s.z1 - s.z0)) / s.lenSq));
        const px = s.x0 + t * (s.x1 - s.x0);
        const pz = s.z0 + t * (s.z1 - s.z0);
        const dist = Math.hypot(x - px, z - pz);
        if (dist <= s.halfW + 0.8 && dist < bestDist) {
          bestDist = dist;
          surface = s.surface;
          roadName = s.road.name || s.road.ref || 'Camino Local';
        }
      }
    }

    let microY = 0;
    if (surface === 'gravel') {
      // Realistic washboard gravel undulation
      microY = Math.sin(x * 0.85) * Math.cos(z * 0.85) * 0.04 + Math.sin(x * 2.1 + z * 1.7) * 0.015;
    } else if (surface === 'offroad') {
      // Uneven Andean field / pasture bumps that visibly work the suspension!
      microY = Math.sin(x * 0.45) * Math.cos(z * 0.55) * 0.095 + Math.sin(x * 1.3 - z * 1.1) * 0.035;
    }

    // Exact 1:1 match with worldBuilder.ts visual road lift so tires sit flush on asphalt!
    const roadLift = surface === 'asphalt' ? 0.29 : surface === 'rural' ? 0.23 : surface === 'gravel' ? 0.20 : 0;

    return {
      height: h + roadLift + microY,
      altitudeM: this.baseElev + h,
      normalX: -dhdx * invLen,
      normalY: invLen,
      normalZ: -dhdz * invLen,
      surface,
      roadName,
      distToRoad: bestDist,
    };
  }

  public findNearestRoadPoint(targetX: number, targetZ: number): { x: number; z: number; heading: number; name: string } {
    let bestD = Infinity;
    let bx = targetX;
    let bz = targetZ;
    let bHeading = 0;
    let bName = 'Camino Real';

    for (const road of this.data.roads) {
      if (road.type === 'track') continue;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x0, z0] = road.points[i];
        const [x1, z1] = road.points[i + 1];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1) continue;
        const t = Math.max(0, Math.min(1, ((targetX - x0) * dx + (targetZ - z0) * dz) / lenSq));
        const px = x0 + t * dx;
        const pz = z0 + t * dz;
        const d = Math.hypot(targetX - px, targetZ - pz);
        if (d < bestD) {
          bestD = d;
          bx = px;
          bz = pz;
          bHeading = Math.atan2(dx, dz);
          bName = road.name || road.ref || 'Camino Real';
        }
      }
    }
    return { x: bx, z: bz, heading: bHeading, name: bName };
  }

  public clampToBounds(x: number, z: number): { x: number; z: number; clamped: boolean } {
    const pad = 40;
    const nx = Math.min(this.xMax - pad, Math.max(this.xMin + pad, x));
    const nz = Math.min(this.zMax - pad, Math.max(this.zMin + pad, z));
    return { x: nx, z: nz, clamped: nx !== x || nz !== z };
  }
}
