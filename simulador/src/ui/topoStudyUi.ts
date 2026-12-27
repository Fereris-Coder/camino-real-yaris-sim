import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MapData, RaceEvent } from '../types';
import { TerrainSystem } from '../physics/terrain';
import { TerrainLayerMode, WorldHandles } from '../render/worldBuilder';

interface ProfileSample {
  distM: number;
  x: number;
  z: number;
  elevM: number;
  slopePct: number;
  headingRad: number;
}

/**
 * Interactive 3D Topographic Study & Route Isolation Controller
 * Allows orbiting the real 3D Salcedo-Panzaleo-Yambo mountain terrain with
 * OpenTopoMap 3D / Satellite draped textures, vertical relief exaggeration,
 * isolated route corridor spotlighting, and an interactive 2D Elevation Profile!
 */
export class TopoStudyUi {
  private readonly panel = document.getElementById('topo-study-panel')!;
  private readonly routeSelect = document.getElementById('topo-route-select') as HTMLSelectElement;
  private readonly layerSelect = document.getElementById('topo-layer-select') as HTMLSelectElement;
  private readonly reliefSlider = document.getElementById('topo-relief-slider') as HTMLInputElement;
  private readonly reliefVal = document.getElementById('topo-relief-val')!;
  private readonly isolateChk = document.getElementById('topo-isolate-chk') as HTMLInputElement;
  private readonly profileCanvas = document.getElementById('topo-profile-canvas') as HTMLCanvasElement;
  private readonly statsEl = document.getElementById('topo-route-stats')!;

  public active = false;
  private readonly controls: OrbitControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly terrain: TerrainSystem;
  private readonly world: WorldHandles;
  private readonly routes: RaceEvent[];
  private readonly onDriveAt: (x: number, z: number, headingRad: number) => void;
  private readonly onExit: () => void;

  private samples: ProfileSample[] = [];
  private hoverIdx = -1;
  private savedLayer: TerrainLayerMode = 'satellite';

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    terrain: TerrainSystem,
    world: WorldHandles,
    routes: RaceEvent[],
    _mapData: MapData,
    onDriveAt: (x: number, z: number, headingRad: number) => void,
    onExit: () => void
  ) {
    this.camera = camera;
    this.terrain = terrain;
    this.world = world;
    this.routes = routes;
    this.onDriveAt = onDriveAt;
    this.onExit = onExit;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 280;
    this.controls.maxDistance = 5200;
    this.controls.enabled = false;

    // Populate routes dropdown
    this.routeSelect.innerHTML =
      routes.map((r) => `<option value="${r.id}">${r.name}</option>`).join('') +
      `<option value="none">Terreno Completo (Sin aislar ruta)</option>`;

    this.routeSelect.addEventListener('change', () => this.applyStudyState());
    this.layerSelect.addEventListener('change', () => {
      const m = this.layerSelect.value as TerrainLayerMode;
      this.world.setTerrainLayer(m);
    });
    this.reliefSlider.addEventListener('input', () => {
      const v = parseFloat(this.reliefSlider.value);
      this.reliefVal.textContent = `${v.toFixed(1)}×`;
      this.world.setVerticalScale(v);
    });
    this.isolateChk.addEventListener('change', () => this.applyStudyState());

    document.getElementById('btn-topo-drive-route')!.addEventListener('click', () => {
      const idx = this.hoverIdx >= 0 && this.hoverIdx < this.samples.length ? this.hoverIdx : 0;
      const s = this.samples[idx];
      this.exit();
      if (s) {
        this.onDriveAt(s.x, s.z, s.headingRad);
      }
    });

    document.getElementById('btn-exit-topo')!.addEventListener('click', () => this.exit());

    // Interactive 2D Elevation Profile hover & click
    this.profileCanvas.addEventListener('mousemove', (e) => {
      if (this.samples.length < 2) return;
      const rect = this.profileCanvas.getBoundingClientRect();
      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.hoverIdx = Math.round(u * (this.samples.length - 1));
      const s = this.samples[this.hoverIdx];
      this.world.setStudyMarker(s.x, s.z, true);
      this.drawProfile();
    });
    this.profileCanvas.addEventListener('mouseleave', () => {
      this.hoverIdx = -1;
      this.world.setStudyMarker(0, 0, false);
      this.drawProfile();
    });
    this.profileCanvas.addEventListener('click', () => {
      if (this.hoverIdx >= 0 && this.hoverIdx < this.samples.length) {
        const s = this.samples[this.hoverIdx];
        this.exit();
        this.onDriveAt(s.x, s.z, s.headingRad);
      }
    });
  }

  public enter(): void {
    if (this.active) return;
    this.active = true;
    this.panel.classList.remove('hidden');
    document.getElementById('hud')!.classList.add('hidden');

    // Switch to OpenTopoMap 3D + 1.8x relief exaggeration so mountains & contour lines pop immediately!
    this.layerSelect.value = 'opentopo';
    this.world.setTerrainLayer('opentopo');
    this.reliefSlider.value = '1.8';
    this.reliefVal.textContent = '1.8×';
    this.world.setVerticalScale(1.8);
    this.isolateChk.checked = true;

    // Position 3D Orbit Camera overlooking the Salcedo-Panzaleo-Camino Real-Yambo mountain range
    this.camera.fov = 50;
    this.camera.up.set(0, 1, 0);
    this.camera.far = 12000;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(-2200, 1450, 2100);
    this.controls.target.set(120, 220, -100);
    this.controls.enabled = true;
    this.controls.update();

    this.applyStudyState();
  }

  public exit(): void {
    if (!this.active) return;
    this.active = false;
    this.controls.enabled = false;
    this.panel.classList.add('hidden');
    document.getElementById('hud')!.classList.remove('hidden');

    // Restore 1:1 true driving scale, show all roads & props, keep selected terrain layer if desired
    this.world.setVerticalScale(1.0);
    this.world.setIsolatedRoute(null, false);
    this.world.setStudyMarker(0, 0, false);
    this.world.setTerrainLayer(this.savedLayer);
    this.camera.far = 3600;
    this.camera.updateProjectionMatrix();
    this.onExit();
  }

  public setDrivingLayer(mode: TerrainLayerMode): void {
    this.savedLayer = mode;
    if (!this.active) {
      this.world.setTerrainLayer(mode);
    }
  }

  public update(): void {
    if (this.active) {
      this.controls.update();
    }
  }

  private applyStudyState(): void {
    const id = this.routeSelect.value;
    const ev = this.routes.find((r) => r.id === id);
    if (!ev) {
      this.samples = [];
      this.world.setIsolatedRoute(null, false);
      this.world.setStudyMarker(0, 0, false);
      this.statsEl.innerHTML = '<span>Mostrando topografía 3D completa de Salcedo – Panzaleo – Laguna de Yambo.</span>';
      this.drawProfile();
      return;
    }

    const rawPts: [number, number][] = ev.checkpoints.map((c) => [c.x, c.z]);
    this.world.setIsolatedRoute(rawPts, this.isolateChk.checked);

    // Sample dense elevation profile along route
    this.samples = [];
    let totalDist = 0;
    let minE = Infinity;
    let maxE = -Infinity;
    let gain = 0;
    let maxSlope = 0;

    for (let i = 0; i < rawPts.length - 1; i++) {
      const [x0, z0] = rawPts[i];
      const [x1, z1] = rawPts[i + 1];
      const segD = Math.hypot(x1 - x0, z1 - z0);
      const heading = Math.atan2(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(segD / 25));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        const x = x0 + (x1 - x0) * f;
        const z = z0 + (z1 - z0) * f;
        const g = this.terrain.sampleGround(x, z);
        const elevM = g.altitudeM;
        if (elevM < minE) minE = elevM;
        if (elevM > maxE) maxE = elevM;
        let slopePct = 0;
        if (this.samples.length > 0) {
          const prev = this.samples[this.samples.length - 1];
          const ds = Math.hypot(x - prev.x, z - prev.z);
          totalDist += ds;
          if (ds > 0.5) {
            slopePct = ((elevM - prev.elevM) / ds) * 100;
            if (elevM > prev.elevM) gain += elevM - prev.elevM;
            if (Math.abs(slopePct) > maxSlope) maxSlope = Math.abs(slopePct);
          }
        }
        this.samples.push({ distM: totalDist, x, z, elevM, slopePct, headingRad: heading });
      }
    }

    // Center orbit target smoothly on the studied route midpoint
    if (this.samples.length > 0) {
      const mid = this.samples[Math.floor(this.samples.length / 2)];
      const sc = parseFloat(this.reliefSlider.value);
      this.controls.target.set(mid.x, this.terrain.getHeightAt(mid.x, mid.z) * sc, mid.z);
    }

    this.statsEl.innerHTML = `
      <span>Dist: <strong>${(totalDist / 1000).toFixed(2)} km</strong></span>
      <span>Alt: <strong>${Math.round(minE)}–${Math.round(maxE)} m</strong></span>
      <span>Desnivel +: <strong>${Math.round(gain)} m</strong></span>
      <span>Pend. máx: <strong>${maxSlope.toFixed(1)}%</strong></span>
    `;
    this.drawProfile();
  }

  private drawProfile(): void {
    const ctx = this.profileCanvas.getContext('2d')!;
    const w = this.profileCanvas.width;
    const h = this.profileCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, w, h);

    if (this.samples.length < 2) {
      ctx.fillStyle = '#9aa7b8';
      ctx.font = '12px Inter, sans-serif';
      ctx.fillText('Selecciona una ruta arriba para aislar su perfil de elevación 3D.', 18, h / 2);
      return;
    }

    const pad = { l: 42, r: 14, t: 14, b: 22 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const maxD = this.samples[this.samples.length - 1].distM || 1;
    let minE = Infinity;
    let maxE = -Infinity;
    for (const s of this.samples) {
      if (s.elevM < minE) minE = s.elevM;
      if (s.elevM > maxE) maxE = s.elevM;
    }
    const spanE = Math.max(25, maxE - minE + 16);
    const baseE = minE - 8;

    const toX = (d: number) => pad.l + (d / maxD) * pw;
    const toY = (e: number) => pad.t + ph * (1 - (e - baseE) / spanE);

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillStyle = '#9aa7b8';
    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (ph * i) / 3;
      const ev = baseE + spanE * (1 - i / 3);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(ev)}m`, 4, y + 3);
    }

    // Filled area under mountain profile
    ctx.beginPath();
    ctx.moveTo(toX(this.samples[0].distM), pad.t + ph);
    for (const s of this.samples) {
      ctx.lineTo(toX(s.distM), toY(s.elevM));
    }
    ctx.lineTo(toX(maxD), pad.t + ph);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
    grad.addColorStop(0, 'rgba(0, 229, 160, 0.32)');
    grad.addColorStop(1, 'rgba(0, 229, 160, 0.03)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Slope-colored profile line
    ctx.lineWidth = 2.6;
    for (let i = 0; i < this.samples.length - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const sl = Math.abs(b.slopePct);
      ctx.strokeStyle = sl < 3 ? '#00e5a0' : sl < 7 ? '#ffb800' : '#ff2e63';
      ctx.beginPath();
      ctx.moveTo(toX(a.distM), toY(a.elevM));
      ctx.lineTo(toX(b.distM), toY(b.elevM));
      ctx.stroke();
    }

    // Hover crosshair + live readout
    if (this.hoverIdx >= 0 && this.hoverIdx < this.samples.length) {
      const s = this.samples[this.hoverIdx];
      const hx = toX(s.distM);
      const hy = toY(s.elevM);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, pad.t);
      ctx.lineTo(hx, pad.t + ph);
      ctx.stroke();

      ctx.fillStyle = '#ff2e63';
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      const label = `Km ${(s.distM / 1000).toFixed(2)} · ${Math.round(s.elevM)}m · ${s.slopePct >= 0 ? '+' : ''}${s.slopePct.toFixed(1)}%`;
      ctx.fillStyle = 'rgba(10,14,20,0.88)';
      const lx = Math.min(w - 190, Math.max(pad.l + 4, hx - 80));
      ctx.fillRect(lx, pad.t + 2, 184, 18);
      ctx.fillStyle = '#f4f7fb';
      ctx.fillText(label, lx + 6, pad.t + 14);
    }

    // Distance axis labels
    ctx.fillStyle = '#9aa7b8';
    ctx.fillText('0 km', pad.l, h - 6);
    ctx.fillText(`${(maxD / 1000).toFixed(2)} km (clic para conducir ahí)`, w - 185, h - 6);
  }
}
