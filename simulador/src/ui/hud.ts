import { ComputedVehicleSpecs, MapData, RaceCheckpoint, VehicleTelemetry } from '../types';
import { RaceStatus } from '../races/raceManager';

export class HudController {
  private readonly tachoCanvas = document.getElementById('tacho-canvas') as HTMLCanvasElement;
  private readonly tachoCtx = this.tachoCanvas.getContext('2d')!;
  private readonly minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly minimapCtx = this.minimapCanvas.getContext('2d')!;
  private readonly gCanvas = document.getElementById('gforce-canvas') as HTMLCanvasElement;
  private readonly gCtx = this.gCanvas.getContext('2d')!;

  private readonly elRoad = document.getElementById('hud-road-name')!;
  private readonly elSurface = document.getElementById('hud-surface')!;
  private readonly elAlt = document.getElementById('hud-altitude')!;
  private readonly elSlope = document.getElementById('hud-slope')!;
  private readonly elAir = document.getElementById('hud-air-density')!;
  private readonly elPi = document.getElementById('hud-pi-badge')!;
  private readonly elGear = document.getElementById('hud-gear')!;
  private readonly elSpeed = document.getElementById('hud-speed')!;
  private readonly elAbs = document.getElementById('tag-abs')!;
  private readonly elTcs = document.getElementById('tag-tcs')!;
  private readonly elShift = document.getElementById('tag-shift')!;

  private readonly elGLat = document.getElementById('tele-glat')!;
  private readonly elGLon = document.getElementById('tele-glon')!;
  private readonly elHp = document.getElementById('tele-hp')!;
  private readonly elTorque = document.getElementById('tele-torque')!;
  private readonly elBoost = document.getElementById('tele-boost')!;
  private readonly elTransMode = document.getElementById('tele-trans-mode')!;
  private readonly elPedals = document.getElementById('tele-pedals')!;

  private readonly wheelFills = ['wf-fl', 'wf-fr', 'wf-rl', 'wf-rr'].map((id) => document.getElementById(id)!);
  private readonly wheelSlips = ['ws-fl', 'ws-fr', 'ws-rl', 'ws-rr'].map((id) => document.getElementById(id)!);

  private readonly raceHud = document.getElementById('race-hud')!;
  private readonly raceName = document.getElementById('race-name')!;
  private readonly raceProg = document.getElementById('race-progress')!;
  private readonly raceTime = document.getElementById('race-time')!;
  private readonly raceCp = document.getElementById('race-cp')!;

  private readonly banner = document.getElementById('center-banner')!;
  private readonly bannerSub = document.getElementById('banner-sub')!;
  private readonly bannerMain = document.getElementById('banner-main')!;

  private readonly mapData: MapData;
  private bannerTimeout: number | null = null;

  constructor(mapData: MapData) {
    this.mapData = mapData;
  }

  public showBanner(sub: string, main: string, durationMs = 1800): void {
    this.bannerSub.textContent = sub;
    this.bannerMain.textContent = main;
    this.banner.classList.remove('hidden');
    if (this.bannerTimeout) window.clearTimeout(this.bannerTimeout);
    if (durationMs > 0) {
      this.bannerTimeout = window.setTimeout(() => {
        this.banner.classList.add('hidden');
      }, durationMs);
    }
  }

  public hideBanner(): void {
    this.banner.classList.add('hidden');
  }

  public update(tel: VehicleTelemetry, specs: ComputedVehicleSpecs, race: RaceStatus): void {
    // Location & topography
    this.elRoad.textContent = tel.roadName;
    const surfLabels: Record<string, string> = {
      asphalt: 'ASFALTO (μ 1.00)',
      rural: 'CAMINO RURAL (μ 0.86)',
      gravel: 'LASTRADO / TIERRA (μ 0.66)',
      offroad: 'CAMPO / PASTO (μ 0.48)',
    };
    this.elSurface.textContent = surfLabels[tel.surface] || tel.surface.toUpperCase();
    this.elAlt.textContent = Math.round(tel.altitudeM).toString();
    const slopeSign = tel.slopePct >= 0 ? '+' : '';
    this.elSlope.textContent = `${slopeSign}${tel.slopePct.toFixed(1)}`;
    this.elAir.textContent = tel.airDensity.toFixed(2);
    this.elPi.textContent = `${specs.piClass} ${specs.piScore}`;

    // Speed & Gear
    this.elSpeed.textContent = Math.round(tel.speedKmh).toString();
    this.elGear.textContent = tel.gear === -1 ? 'R' : tel.gear === 0 ? 'N' : String(tel.gear);
    this.elShift.textContent = tel.autoShift ? 'AT' : 'MT';
    this.elShift.classList.toggle('on', !tel.autoShift);

    this.elAbs.classList.toggle('active', tel.absActive);
    this.elTcs.classList.toggle('active', tel.tcsActive);

    // Telemetry panel
    this.elGLat.textContent = tel.gLat.toFixed(2);
    this.elGLon.textContent = tel.gLon.toFixed(2);
    this.elHp.textContent = `${Math.round(tel.wheelHp)} hp`;
    this.elTorque.textContent = `${Math.round(Math.max(0, tel.engineTorqueNm))} Nm`;
    this.elBoost.textContent = `${tel.boostBar.toFixed(2)} bar`;
    this.elTransMode.textContent = tel.autoShift ? 'AUTO (X cambiar)' : 'MANUAL (E/Q)';
    this.elPedals.textContent = `${Math.round(tel.throttle * 100)}% / ${Math.round(tel.brake * 100)}%`;

    for (let i = 0; i < 4; i++) {
      const w = tel.wheels[i];
      const hPct = Math.round(w.compression * 100);
      this.wheelFills[i].style.height = `${hPct}%`;
      this.wheelFills[i].style.background =
        w.tempC > 105 ? '#ff2e63' : w.skidIntensity > 0.35 ? '#ffb800' : w.tempC >= 50 ? '#00e5a0' : '#38bdf8';
      this.wheelSlips[i].textContent = `${Math.round(w.tempC)}°C`;
    }

    // Race HUD
    if (race.active && race.event) {
      this.raceHud.classList.remove('hidden');
      this.raceName.textContent = race.event.name;
      this.raceProg.textContent = String(race.progressPct);
      this.raceTime.textContent = formatTime(race.elapsedSec);
      this.raceCp.textContent = `${Math.min(race.checkpointIndex, race.event.checkpoints.length - 1)}/${race.event.checkpoints.length - 1}`;
    } else {
      this.raceHud.classList.add('hidden');
    }

    this.drawTachometer(tel);
    this.drawGForce(tel.gLat, tel.gLon);
    this.drawMinimap(tel, race.active && race.event ? race.event.checkpoints : null, race.checkpointIndex);
  }

  private drawTachometer(tel: VehicleTelemetry): void {
    const ctx = this.tachoCtx;
    const w = this.tachoCanvas.width;
    const h = this.tachoCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = 98;

    ctx.clearRect(0, 0, w, h);

    // Subtle dark disc
    ctx.beginPath();
    ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 14, 21, 0.72)';
    ctx.fill();

    const startAng = Math.PI * 0.78;
    const endAng = Math.PI * 2.15;
    const span = endAng - startAng;
    const maxRpm = Math.max(8000, Math.ceil((tel.redlineRpm + 800) / 1000) * 1000);
    const redlineFrac = (tel.redlineRpm - 500) / maxRpm;
    const rpmFrac = Math.min(1, Math.max(0, tel.rpm / maxRpm));

    // Background arc
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, endAng);
    ctx.stroke();

    // Redline zone
    ctx.strokeStyle = 'rgba(255, 46, 99, 0.75)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng + redlineFrac * span, endAng);
    ctx.stroke();

    // Live RPM fill arc
    ctx.strokeStyle = rpmFrac >= redlineFrac ? '#ff2e63' : '#00e5a0';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, startAng + rpmFrac * span);
    ctx.stroke();

    // Tick marks (1..8)
    ctx.font = '700 12px JetBrains Mono, monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxK = Math.floor(maxRpm / 1000);
    for (let k = 0; k <= maxK; k++) {
      const a = startAng + (k / maxK) * span;
      const x1 = cx + Math.cos(a) * (r - 12);
      const y1 = cy + Math.sin(a) * (r - 12);
      const x2 = cx + Math.cos(a) * (r - 4);
      const y2 = cy + Math.sin(a) * (r - 4);
      ctx.strokeStyle = k * 1000 >= tel.redlineRpm - 500 ? '#ff2e63' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const lx = cx + Math.cos(a) * (r - 24);
      const ly = cy + Math.sin(a) * (r - 24);
      ctx.fillText(String(k), lx, ly);
    }

    // Needle
    const na = startAng + rpmFrac * span;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(na) * 48, cy + Math.sin(na) * 48);
    ctx.lineTo(cx + Math.cos(na) * (r + 4), cy + Math.sin(na) * (r + 4));
    ctx.stroke();
  }

  private drawGForce(gLat: number, gLon: number): void {
    const ctx = this.gCtx;
    const s = this.gCanvas.width;
    const c = s / 2;
    const r = s * 0.42;

    ctx.clearRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(c - r, c);
    ctx.lineTo(c + r, c);
    ctx.moveTo(c, c - r);
    ctx.lineTo(c, c + r);
    ctx.stroke();

    const px = c + Math.max(-1.4, Math.min(1.4, gLat)) * (r / 1.4);
    const py = c - Math.max(-1.4, Math.min(1.4, gLon)) * (r / 1.4);

    ctx.fillStyle = '#00e5a0';
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawMinimap(tel: VehicleTelemetry, cps: RaceCheckpoint[] | null, activeCp: number): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size / 2;
    const scale = 0.16; // pixels per meter

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0d141d';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);

    // Forza-style heading-up rotation: car's forward vector (sinH, cosH) always points UP (0, -1)!
    // Vector (dx, dz) rotated so (sinH, cosH) -> (0, -1):
    // angle = headingRad - Math.PI
    const rot = tel.headingRad - Math.PI;
    ctx.rotate(rot);

    // Water (Laguna de Yambo)
    ctx.fillStyle = '#1b5f7a';
    for (const w of this.mapData.waters) {
      ctx.beginPath();
      w.points.forEach(([wx, wz], idx) => {
        const px = (wx - tel.x) * scale;
        const py = (wz - tel.z) * scale;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Real OSM roads
    for (const road of this.mapData.roads) {
      const isE35 = road.type === 'trunk' || road.ref.includes('E35');
      ctx.strokeStyle = isE35 ? '#f2c94c' : road.surface === 'asphalt' ? '#94a3b8' : '#475569';
      ctx.lineWidth = isE35 ? 3.5 : road.surface === 'asphalt' ? 2.2 : 1.1;
      ctx.beginPath();
      road.points.forEach(([rx, rz], idx) => {
        const px = (rx - tel.x) * scale;
        const py = (rz - tel.z) * scale;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Active race route
    if (cps && cps.length > 1) {
      ctx.strokeStyle = '#00e5a0';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      cps.forEach((cp, idx) => {
        const px = (cp.x - tel.x) * scale;
        const py = (cp.z - tel.z) * scale;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      if (activeCp < cps.length) {
        const target = cps[activeCp];
        ctx.fillStyle = '#ff2e63';
        ctx.beginPath();
        ctx.arc((target.x - tel.x) * scale, (target.z - tel.z) * scale, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    // Fixed center Yaris arrow pointing UP (Forza Horizon style)
    ctx.save();
    ctx.translate(half, half);
    ctx.fillStyle = '#00e5a0';
    ctx.strokeStyle = '#06120e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(6.5, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const centi = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(centi).padStart(2, '0')}`;
}
