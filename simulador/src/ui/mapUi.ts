import { MapData, RaceEvent } from '../types';
import { RaceManager } from '../races/raceManager';
import { formatTime } from './hud';

export class MapUi {
  private readonly modal = document.getElementById('map-modal')!;
  private readonly canvas = document.getElementById('fullmap-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly raceListEl = document.getElementById('race-list')!;
  private readonly landmarkListEl = document.getElementById('landmark-list')!;

  private readonly data: MapData;
  private readonly races: RaceManager;
  private onTeleport: (x: number, z: number) => void;
  private onStartRace: (eventId: string) => void;

  constructor(
    data: MapData,
    races: RaceManager,
    onTeleport: (x: number, z: number) => void,
    onStartRace: (eventId: string) => void,
    onClose: () => void
  ) {
    this.data = data;
    this.races = races;
    this.onTeleport = onTeleport;
    this.onStartRace = onStartRace;

    document.getElementById('btn-close-map')!.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose();
    });
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) onClose();
    });

    // Click on topographic map to teleport Yaris onto the nearest road!
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const u = (e.clientX - rect.left) / rect.width;
      const v = (e.clientY - rect.top) / rect.height;
      const wx = this.data.meta.xMin + u * (this.data.meta.xMax - this.data.meta.xMin);
      const wz = this.data.meta.zMin + v * (this.data.meta.zMax - this.data.meta.zMin);
      this.onTeleport(wx, wz);
      onClose();
    });
  }

  public open(carX: number, carZ: number): void {
    this.modal.classList.remove('hidden');
    this.renderSidebar();
    this.drawMap(carX, carZ);
  }

  public close(): void {
    this.modal.classList.add('hidden');
  }

  public isOpen(): boolean {
    return !this.modal.classList.contains('hidden');
  }

  private renderSidebar(): void {
    this.raceListEl.innerHTML = '';
    for (const ev of this.races.events) {
      const best = this.races.getBestTime(ev.id);
      const card = document.createElement('button');
      card.className = 'race-card';
      card.innerHTML = `
        <h4>${ev.name}</h4>
        <p>${ev.subtitle}</p>
        <div class="race-meta">
          <span>${ev.distanceKm} km</span>
          <span>+${ev.elevationGainM}m desnivel</span>
          <span>${best !== null ? `Récord: ${formatTime(best)}` : 'Sin récord'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.onStartRace(ev.id);
        this.close();
      });
      this.raceListEl.appendChild(card);
    }

    this.landmarkListEl.innerHTML = '';
    for (const lm of this.data.landmarks) {
      const btn = document.createElement('button');
      btn.className = 'lm-btn';
      btn.innerHTML = `<strong>${lm.name}</strong>`;
      btn.addEventListener('click', () => {
        this.onTeleport(lm.x, lm.z);
        this.close();
      });
      this.landmarkListEl.appendChild(btn);
    }
  }

  private drawMap(carX: number, carZ: number): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const meta = this.data.meta;

    const toX = (x: number) => ((x - meta.xMin) / (meta.xMax - meta.xMin)) * w;
    const toY = (z: number) => ((z - meta.zMin) / (meta.zMax - meta.zMin)) * h;

    // 1. Topographic elevation heatmap background
    const cellW = w / (meta.cols - 1);
    const cellH = h / (meta.rows - 1);
    const elevSpan = Math.max(1, meta.maxElevation - meta.minElevation);

    for (let r = 0; r < meta.rows; r++) {
      for (let c = 0; c < meta.cols; c++) {
        const e = this.data.elevations[r][c];
        const t = (e - meta.minElevation) / elevSpan;
        const R = Math.round(24 + t * 55);
        const G = Math.round(45 + t * 48);
        const B = Math.round(32 + (1 - t) * 26);
        ctx.fillStyle = `rgb(${R},${G},${B})`;
        ctx.fillRect(c * cellW, r * cellH, cellW + 1, cellH + 1);
      }
    }

    // 2. Laguna de Yambo
    ctx.fillStyle = '#2d9cdb';
    for (const water of this.data.waters) {
      ctx.beginPath();
      water.points.forEach(([wx, wz], idx) => {
        if (idx === 0) ctx.moveTo(toX(wx), toY(wz));
        else ctx.lineTo(toX(wx), toY(wz));
      });
      ctx.closePath();
      ctx.fill();
    }

    // 3. All real OSM roads
    for (const road of this.data.roads) {
      const isE35 = road.type === 'trunk' || road.ref.includes('E35');
      ctx.strokeStyle = isE35 ? '#f2c94c' : road.surface === 'asphalt' ? '#e2e8f0' : 'rgba(148,163,184,0.55)';
      ctx.lineWidth = isE35 ? 3.5 : road.surface === 'asphalt' ? 1.8 : 1.0;
      ctx.beginPath();
      road.points.forEach(([rx, rz], idx) => {
        if (idx === 0) ctx.moveTo(toX(rx), toY(rz));
        else ctx.lineTo(toX(rx), toY(rz));
      });
      ctx.stroke();
    }

    // 4. Race route previews
    this.races.events.forEach((ev: RaceEvent, idx: number) => {
      ctx.strokeStyle = idx === 0 ? 'rgba(0,229,160,0.6)' : idx === 1 ? 'rgba(255,46,99,0.55)' : 'rgba(255,184,0,0.55)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ev.checkpoints.forEach((cp, i) => {
        if (i === 0) ctx.moveTo(toX(cp.x), toY(cp.z));
        else ctx.lineTo(toX(cp.x), toY(cp.z));
      });
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // 5. Landmarks
    ctx.font = '600 11px Inter, sans-serif';
    for (const lm of this.data.landmarks) {
      const px = toX(lm.x);
      const py = toY(lm.z);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(10,14,20,0.75)';
      ctx.fillRect(px + 6, py - 9, ctx.measureText(lm.name).width + 8, 15);
      ctx.fillStyle = '#f4f7fb';
      ctx.fillText(lm.name, px + 10, py + 2);
    }

    // 6. Player Yaris marker
    const cx = toX(carX);
    const cy = toY(carZ);
    ctx.fillStyle = '#00e5a0';
    ctx.strokeStyle = '#05140f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
