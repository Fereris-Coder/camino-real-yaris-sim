import { MapData, RaceCheckpoint, RaceEvent } from '../types';
import { TerrainSystem } from '../physics/terrain';

export interface RaceStatus {
  active: boolean;
  event: RaceEvent | null;
  checkpointIndex: number;
  elapsedSec: number;
  countdownSec: number;
  finished: boolean;
  progressPct: number;
}

/**
 * Generates real point-to-point sprint routes snapped to the real
 * Salcedo - Panzaleo - Camino Real - Laguna de Yambo road network.
 */
export function buildRealRaces(terrain: TerrainSystem, _data: MapData): RaceEvent[] {
  const snapRoute = (rawWaypoints: [number, number][]): { cps: RaceCheckpoint[]; heading: number; distKm: number; gainM: number } => {
    const cps: RaceCheckpoint[] = [];
    for (const [wx, wz] of rawWaypoints) {
      const snapped = terrain.findNearestRoadPoint(wx, wz);
      cps.push({ x: snapped.x, z: snapped.z, radius: 18 });
    }
    let dist = 0;
    let gain = 0;
    for (let i = 0; i < cps.length - 1; i++) {
      dist += Math.hypot(cps[i + 1].x - cps[i].x, cps[i + 1].z - cps[i].z);
      const h0 = terrain.getHeightAt(cps[i].x, cps[i].z);
      const h1 = terrain.getHeightAt(cps[i + 1].x, cps[i + 1].z);
      if (h1 > h0) gain += h1 - h0;
    }
    const heading =
      cps.length >= 2 ? Math.atan2(cps[1].x - cps[0].x, cps[1].z - cps[0].z) : 0;
    return {
      cps,
      heading,
      distKm: Number((dist / 1000).toFixed(2)),
      gainM: Math.round(gain),
    };
  };

  // Route 1: Camino Real Sprint (North-South agricultural straight & bends through Santa Lucía)
  const r1 = snapRoute([
    [-380, -1050],
    [-380, -650],
    [-370, -250],
    [-360, 150],
    [-350, 550],
    [-340, 950],
    [-120, 1300],
    [250, 1650],
  ]);

  // Route 2: Panamericana E35 Salcedo -> Mirador Laguna de Yambo
  const r2 = snapRoute([
    [420, -2100],
    [550, -1650],
    [760, -1200],
    [740, -700],
    [720, -200],
    [750, 350],
    [780, 900],
    [700, 1450],
    [640, 1850],
  ]);

  // Route 3: Subida Panzaleo -> Calle Carlos García -> Camino Real (Technical Hillclimb!)
  const r3 = snapRoute([
    [580, -1800],
    [420, -1350],
    [220, -1000],
    [80, -650],
    [-150, -450],
    [-370, -300],
    [-380, -850],
  ]);

  return [
    {
      id: 'camino-real-sprint',
      name: 'CAMINO REAL SPRINT',
      subtitle: 'Tramo clásico rural Santa Lucía → Mirador Yambo',
      distanceKm: r1.distKm,
      elevationGainM: r1.gainM,
      startHeadingRad: r1.heading,
      checkpoints: r1.cps,
    },
    {
      id: 'e35-salcedo-yambo',
      name: 'PANAMERICANA E35 · SALCEDO–YAMBO',
      subtitle: 'Alta velocidad desde Primax Salcedo hasta Laguna de Yambo',
      distanceKm: r2.distKm,
      elevationGainM: r2.gainM,
      startHeadingRad: r2.heading,
      checkpoints: r2.cps,
    },
    {
      id: 'panzaleo-hillclimb',
      name: 'TREPADA PANZALEO – CARLOS GARCÍA',
      subtitle: 'Curvas técnicas y pendiente real poniendo a prueba tu 1NZ-FE',
      distanceKm: r3.distKm,
      elevationGainM: r3.gainM,
      startHeadingRad: r3.heading,
      checkpoints: r3.cps,
    },
  ];
}

export class RaceManager {
  public readonly events: RaceEvent[];
  public status: RaceStatus = {
    active: false,
    event: null,
    checkpointIndex: 0,
    elapsedSec: 0,
    countdownSec: 0,
    finished: false,
    progressPct: 0,
  };

  constructor(events: RaceEvent[]) {
    this.events = events;
  }

  public startRace(eventId: string): RaceEvent | null {
    const ev = this.events.find((e) => e.id === eventId) || null;
    if (!ev) return null;
    this.status = {
      active: true,
      event: ev,
      checkpointIndex: 1, // CP 0 is the start line
      elapsedSec: 0,
      countdownSec: 3.0,
      finished: false,
      progressPct: 0,
    };
    return ev;
  }

  public abort(): void {
    this.status.active = false;
    this.status.event = null;
    this.status.finished = false;
  }

  public update(dt: number, carX: number, carZ: number): { cpHit: boolean; justFinished: boolean } {
    const st = this.status;
    if (!st.active || !st.event || st.finished) {
      return { cpHit: false, justFinished: false };
    }

    if (st.countdownSec > 0) {
      st.countdownSec = Math.max(0, st.countdownSec - dt);
      return { cpHit: false, justFinished: false };
    }

    st.elapsedSec += dt;
    const cps = st.event.checkpoints;
    const target = cps[st.checkpointIndex];
    const dist = Math.hypot(carX - target.x, carZ - target.z);

    if (dist <= target.radius) {
      st.checkpointIndex++;
      if (st.checkpointIndex >= cps.length) {
        st.finished = true;
        st.progressPct = 100;
        this.saveBestTime(st.event.id, st.elapsedSec);
        return { cpHit: true, justFinished: true };
      }
      st.progressPct = Math.round(((st.checkpointIndex - 1) / (cps.length - 1)) * 100);
      return { cpHit: true, justFinished: false };
    }

    // Smooth interpolated progress
    const prev = cps[st.checkpointIndex - 1];
    const segLen = Math.max(1, Math.hypot(target.x - prev.x, target.z - prev.z));
    const segFrac = Math.max(0, Math.min(1, 1 - dist / segLen));
    st.progressPct = Math.min(
      99,
      Math.round(((st.checkpointIndex - 1 + segFrac) / (cps.length - 1)) * 100)
    );
    return { cpHit: false, justFinished: false };
  }

  public getBestTime(eventId: string): number | null {
    const raw = localStorage.getItem(`camino_real_best_${eventId}`);
    return raw ? parseFloat(raw) : null;
  }

  private saveBestTime(eventId: string, sec: number): void {
    const prev = this.getBestTime(eventId);
    if (prev === null || sec < prev) {
      localStorage.setItem(`camino_real_best_${eventId}`, sec.toFixed(2));
    }
  }
}
