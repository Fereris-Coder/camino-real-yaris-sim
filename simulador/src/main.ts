import './style.css';
import * as THREE from 'three';
import { MapData, TuneState, UpgradeState } from './types';
import { computeVehicleSpecs, createStockTune, createStockUpgrades } from './physics/yarisSpecs';
import { TerrainSystem } from './physics/terrain';
import { ControlInputs, VehiclePhysics } from './physics/vehiclePhysics';
import { buildSalcedoWorld, TerrainLayerMode } from './render/worldBuilder';
import { YarisModel } from './render/yarisModel';
import { TireEffects } from './render/tireEffects';
import { EngineAudio } from './audio/engineAudio';
import { buildRealRaces, RaceManager } from './races/raceManager';
import { formatTime, HudController } from './ui/hud';
import { GarageUi } from './ui/garageUi';
import { MapUi } from './ui/mapUi';
import { TopoStudyUi } from './ui/topoStudyUi';

type CameraMode = 'chase' | 'cockpit' | 'hood' | 'far';
const CAM_MODES: CameraMode[] = ['chase', 'cockpit', 'hood', 'far'];
const CAM_LABELS: Record<CameraMode, string> = {
  chase: 'PERSECUCIÓN',
  cockpit: 'CABINA (INTERIOR)',
  hood: 'CAPÓ',
  far: 'LEJANA',
};

const STORAGE_KEY = 'camino_real_yaris_setup_v1';

function loadSavedSetup(): { upgrades: UpgradeState; tune: TuneState } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        upgrades: { ...createStockUpgrades(), ...parsed.upgrades },
        tune: { ...createStockTune(), ...parsed.tune },
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return { upgrades: createStockUpgrades(), tune: createStockTune() };
}

function saveSetup(upgrades: UpgradeState, tune: TuneState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ upgrades, tune }));
  } catch {
    // ignore
  }
}

async function bootstrap(): Promise<void> {
  const barFill = document.getElementById('loading-bar-fill')!;
  const statusEl = document.getElementById('loading-status')!;

  const setProgress = (pct: number, msg: string) => {
    barFill.style.width = `${pct}%`;
    statusEl.textContent = msg;
  };

  setProgress(25, 'Cargando modelo DEM real (Salcedo–Panzaleo–Yambo)...');
  const resp = await fetch('/data/salcedo_map.json');
  const mapData: MapData = await resp.json();

  setProgress(55, `Construyendo topografía (${mapData.meta.minElevation}–${mapData.meta.maxElevation} msnm) y ${mapData.roads.length} caminos reales...`);
  const terrain = new TerrainSystem(mapData);

  // Setup Renderer
  const canvas = document.getElementById('sim-canvas') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.15, 2200);

  // Build World + Procedural PMREM Sky Environment Reflections (gives Yaris clearcoat real glossy sheen!)
  const world = buildSalcedoWorld(terrain, mapData);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x8ec2e6);
  const envTop = new THREE.Mesh(
    new THREE.SphereGeometry(20, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xcfe7f7, side: THREE.BackSide })
  );
  const envSun = new THREE.Mesh(
    new THREE.SphereGeometry(2.5, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff5d8 })
  );
  envSun.position.set(10, 9, 7);
  const envGround = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshBasicMaterial({ color: 0x5c6848 })
  );
  envGround.rotation.x = -Math.PI / 2;
  envGround.position.y = -4;
  envScene.add(envTop, envSun, envGround);
  world.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();

  setProgress(80, 'Inicializando motor de física 120Hz (Toyota Yaris 2009 1NZ-FE)...');
  let { upgrades, tune } = loadSavedSetup();
  let specs = computeVehicleSpecs(upgrades, tune);

  const physics = new VehiclePhysics(specs, tune);
  const yaris = new YarisModel();
  yaris.applyUpgradesVisual(upgrades, specs);
  world.scene.add(yaris.root);
  const tireEffects = new TireEffects(world.scene);

  // Spawn Yaris directly on the wide asphalt Panamericana E35 highway approaching Peaje Panzaleo!
  const e35Road = mapData.roads.find((r) => (r.type === 'trunk' || r.ref.includes('E35')) && r.points.length >= 3);
  if (e35Road) {
    const mid = Math.floor(e35Road.points.length * 0.4);
    const [sx, sz] = e35Road.points[mid];
    const [nx, nz] = e35Road.points[Math.min(e35Road.points.length - 1, mid + 1)];
    const heading = Math.atan2(nx - sx, nz - sz);
    physics.resetAt(sx, sz, heading, terrain);
  } else {
    const spawnRef = mapData.landmarks.find((l) => l.name.includes('Peaje')) || { x: 750, z: -1200 };
    const spawnRoad = terrain.findNearestRoadPoint(spawnRef.x, spawnRef.z);
    physics.resetAt(spawnRoad.x, spawnRoad.z, spawnRoad.heading, terrain);
  }

  // Audio, Races & UI
  const audio = new EngineAudio();
  const raceManager = new RaceManager(buildRealRaces(terrain, mapData));
  const hud = new HudController(mapData);

  const applySetupChange = (up: UpgradeState, tn: TuneState) => {
    upgrades = up;
    tune = tn;
    specs = computeVehicleSpecs(upgrades, tune);
    physics.updateConfig(specs, tune);
    yaris.applyUpgradesVisual(upgrades, specs);
    saveSetup(upgrades, tune);
    return specs;
  };

  const garageUi = new GarageUi(
    upgrades,
    tune,
    applySetupChange,
    () => {
      const stockUp = createStockUpgrades();
      const stockTn = createStockTune();
      const sp = applySetupChange(stockUp, stockTn);
      return { up: stockUp, tune: stockTn, specs: sp };
    },
    () => garageUi.close()
  );

  const teleportToNearestRoad = (x: number, z: number) => {
    const pt = terrain.findNearestRoadPoint(x, z);
    physics.resetAt(pt.x, pt.z, pt.heading, terrain);
    hud.showBanner('TELETRANSPORTE', pt.name.toUpperCase(), 1500);
  };

  const startRaceEvent = (eventId: string) => {
    const ev = raceManager.startRace(eventId);
    if (!ev) return;
    const startCp = ev.checkpoints[0];
    physics.resetAt(startCp.x, startCp.z, ev.startHeadingRad, terrain);
    world.setCheckpoints(ev.checkpoints, 1);
    hud.showBanner(ev.name, '3', 950);
  };

  const mapUi = new MapUi(
    mapData,
    raceManager,
    teleportToNearestRoad,
    startRaceEvent,
    () => mapUi.close()
  );

  // 3D Topographic Mountain & Isolated Route Study Mode (O key)
  const topoStudyUi = new TopoStudyUi(
    camera,
    renderer.domElement,
    terrain,
    world,
    raceManager.events,
    mapData,
    (x, z, headingRad) => {
      physics.resetAt(x, z, headingRad, terrain);
      hud.showBanner('RUTA DE ESTUDIO', 'TOYOTA YARIS 2009 LISTO', 1600);
    },
    () => {
      // Restore camera cleanly on exit
      camPosSmooth.set(physics.x, physics.y + 4, physics.z - 8);
    }
  );

  const LAYER_MODES: TerrainLayerMode[] = ['satellite', 'opentopo', 'hypsometric'];
  const LAYER_LABELS: Record<TerrainLayerMode, string> = {
    satellite: 'SATÉLITE',
    opentopo: 'OPENTOPO 3D',
    hypsometric: 'RELIEVE 20m',
  };
  let layerIdx = 0;
  const cycleTerrainLayer = () => {
    layerIdx = (layerIdx + 1) % LAYER_MODES.length;
    const m = LAYER_MODES[layerIdx];
    topoStudyUi.setDrivingLayer(m);
    document.getElementById('layer-label')!.textContent = LAYER_LABELS[m];
  };

  // Camera state (start in Chase, press C for immersive Pilot Cockpit with G-Force & Look-to-Apex!)
  let camIndex = 0;
  const camPosSmooth = new THREE.Vector3(physics.x, physics.y + 4, physics.z - 8);
  const camLookSmooth = new THREE.Vector3(physics.x, physics.y + 1, physics.z);
  let cockpitLookYaw = 0;
  let headSwayX = 0;
  let headSwayZ = 0;

  const cycleCamera = () => {
    camIndex = (camIndex + 1) % CAM_MODES.length;
    const m = CAM_MODES[camIndex];
    yaris.setCockpitMode(m === 'cockpit');
    document.getElementById('cam-label')!.textContent = CAM_LABELS[m];
  };

  // Input Handling
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (code === 'Escape') {
        if (topoStudyUi.active) topoStudyUi.exit();
        else if (garageUi.isOpen()) garageUi.close();
        else if (mapUi.isOpen()) mapUi.close();
        else if (raceManager.status.active) {
          raceManager.abort();
          world.setCheckpoints([], 0);
        }
      } else if (code === 'KeyO') {
        if (topoStudyUi.active) topoStudyUi.exit();
        else {
          garageUi.close();
          mapUi.close();
          topoStudyUi.enter();
        }
      } else if (code === 'KeyG' && !topoStudyUi.active) {
        if (garageUi.isOpen()) garageUi.close();
        else {
          mapUi.close();
          garageUi.open(specs);
        }
      } else if (code === 'KeyM' && !topoStudyUi.active) {
        if (mapUi.isOpen()) mapUi.close();
        else {
          garageUi.close();
          mapUi.open(physics.x, physics.z);
        }
      } else if (!garageUi.isOpen() && !mapUi.isOpen() && !topoStudyUi.active) {
        if (code === 'KeyC') cycleCamera();
        else if (code === 'KeyL') cycleTerrainLayer();
        else if (code === 'KeyT') document.getElementById('telemetry-panel')!.classList.toggle('hidden');
        else if (code === 'KeyV') {
          const on = audio.toggle();
          document.getElementById('audio-label')!.textContent = on ? 'AUDIO ON' : 'AUDIO OFF';
        } else if (code === 'KeyR') {
          teleportToNearestRoad(physics.x, physics.z);
        } else if (code === 'KeyX') {
          physics.autoShift = !physics.autoShift;
          hud.showBanner('TRANSMISIÓN', physics.autoShift ? 'AUTOMÁTICA' : 'MANUAL (E / Q)', 1300);
        } else if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
          physics.shiftUp();
        } else if (code === 'KeyQ' || code === 'ControlLeft') {
          physics.shiftDown();
        }
      }
    }
    keys.add(code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // HUD buttons
  document.getElementById('btn-open-topo')!.addEventListener('click', () => {
    garageUi.close();
    mapUi.close();
    topoStudyUi.enter();
  });
  document.getElementById('btn-cycle-layer')!.addEventListener('click', cycleTerrainLayer);
  document.getElementById('btn-open-garage')!.addEventListener('click', () => {
    mapUi.close();
    garageUi.open(specs);
  });
  document.getElementById('btn-open-map')!.addEventListener('click', () => {
    garageUi.close();
    mapUi.open(physics.x, physics.z);
  });
  document.getElementById('btn-toggle-telemetry')!.addEventListener('click', () => {
    document.getElementById('telemetry-panel')!.classList.toggle('hidden');
  });
  document.getElementById('btn-cycle-camera')!.addEventListener('click', cycleCamera);
  document.getElementById('btn-toggle-audio')!.addEventListener('click', () => {
    const on = audio.toggle();
    document.getElementById('audio-label')!.textContent = on ? 'AUDIO ON' : 'AUDIO OFF';
  });
  document.getElementById('btn-reset-car')!.addEventListener('click', () => {
    teleportToNearestRoad(physics.x, physics.z);
  });
  document.getElementById('btn-abort-race')!.addEventListener('click', () => {
    raceManager.abort();
    world.setCheckpoints([], 0);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Hide loading & show HUD
  setProgress(100, '¡Listo!');
  document.getElementById('loading-overlay')!.classList.add('hidden');
  document.getElementById('hud')!.classList.remove('hidden');
  hud.showBanner('SALCEDO · PANZALEO · YAMBO', 'TOYOTA YARIS 2009', 2200);

  // Main Loop: 120Hz Fixed-Timestep Physics + 60fps Render
  const FIXED_DT = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();
  let lastCountdownInt = 0;

  // Gamepad / Steering Wheel polling helper (Xbox / PlayStation / Logitech G29)
  let prevPadShiftUp = false;
  let prevPadShiftDown = false;
  const readInputs = (inCountdown: boolean): ControlInputs => {
    if (inCountdown) {
      return { throttle: 0, brake: 0, steer: 0, handbrake: 0, isAnalog: false };
    }
    let throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
    let brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
    let steer =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    let handbrake = keys.has('Space') ? 1 : 0;
    let isAnalog = false;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const axisSteer = Math.abs(pad.axes[0] || 0) > 0.06 ? pad.axes[0] : 0;
      const rt = pad.buttons[7]?.value || 0;
      const lt = pad.buttons[6]?.value || 0;
      const hb = pad.buttons[0]?.pressed || pad.buttons[1]?.pressed ? 1 : 0;
      if (Math.abs(axisSteer) > 0 || rt > 0.04 || lt > 0.04 || hb > 0) {
        steer = axisSteer;
        throttle = Math.max(throttle, rt);
        brake = Math.max(brake, lt);
        handbrake = Math.max(handbrake, hb);
        isAnalog = true;
      }
      const rb = !!pad.buttons[5]?.pressed;
      const lb = !!pad.buttons[4]?.pressed;
      if (rb && !prevPadShiftUp) physics.shiftUp();
      if (lb && !prevPadShiftDown) physics.shiftDown();
      prevPadShiftUp = rb;
      prevPadShiftDown = lb;
    }

    return { throttle, brake, steer, handbrake, isAnalog };
  };

  const animate = (now: number) => {
    requestAnimationFrame(animate);
    const frameDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    const paused = garageUi.isOpen() || mapUi.isOpen() || topoStudyUi.active;

    if (!paused) {
      const inCountdown = raceManager.status.active && raceManager.status.countdownSec > 0;
      const inputs = readInputs(inCountdown);

      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        physics.step(FIXED_DT, inputs, terrain);
        accumulator -= FIXED_DT;
      }
      tireEffects.update(frameDt, physics.telemetry);

      // Race update
      if (raceManager.status.active && raceManager.status.event) {
        const prevCd = Math.ceil(raceManager.status.countdownSec);
        const res = raceManager.update(frameDt, physics.x, physics.z);
        const curCd = Math.ceil(raceManager.status.countdownSec);
        if (curCd > 0 && curCd !== lastCountdownInt) {
          lastCountdownInt = curCd;
          hud.showBanner(raceManager.status.event.name, String(curCd), 950);
        } else if (prevCd > 0 && curCd === 0) {
          lastCountdownInt = 0;
          hud.showBanner(raceManager.status.event.name, '¡SALIDA!', 1100);
        }
        if (res.cpHit) {
          world.setCheckpoints(raceManager.status.event.checkpoints, raceManager.status.checkpointIndex);
          if (res.justFinished) {
            hud.showBanner(
              `META · ${raceManager.status.event.name}`,
              formatTime(raceManager.status.elapsedSec),
              4200
            );
            world.setCheckpoints([], 0);
          }
        }
      }

      audio.update(physics.telemetry);
    }

    if (topoStudyUi.active) {
      topoStudyUi.update();
      renderer.render(world.scene, camera);
      return;
    }

    // Sync 3D Yaris (including live 3D center speedometer/RPM when in cockpit!)
    const mode = CAM_MODES[camIndex];
    yaris.sync(physics.telemetry, physics.wheelSpinAngle, mode === 'cockpit');

    // Move directional shadow frustum with Yaris so shadows stay razor sharp across the 5km map!
    world.sunLight.position.set(physics.x + 120, physics.y + 190, physics.z + 90);
    world.sunLight.target.position.set(physics.x, physics.y, physics.z);

    // Camera Update
    const sinH = Math.sin(physics.heading);
    const cosH = Math.cos(physics.heading);
    const rightX = -cosH;
    const rightZ = sinH;

    // Dynamic Forza-style FOV speed sensation
    const targetFov = mode === 'cockpit' ? 66 + Math.min(10, physics.telemetry.speedKmh * 0.06) : 60 + Math.min(14, physics.telemetry.speedKmh * 0.09);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, frameDt * 6);
      camera.updateProjectionMatrix();
    }

    if (mode === 'cockpit') {
      // IMMERSIVE PILOT CAMERA:
      // 1) G-force head sway (leans with lateral G in corners, dives slightly on braking, pushes back on throttle)
      const targetSwayX = Math.max(-0.075, Math.min(0.075, physics.telemetry.gLat * 0.065));
      const targetSwayZ = Math.max(-0.06, Math.min(0.06, -physics.telemetry.gLon * 0.055));
      headSwayX += (targetSwayX - headSwayX) * Math.min(1, frameDt * 9);
      headSwayZ += (targetSwayZ - headSwayZ) * Math.min(1, frameDt * 9);

      // 2) Look-to-Apex: pilot naturally turns head up to +/- 11 deg into the corner!
      const targetApexYaw = -((physics.telemetry.steerAngleDeg * Math.PI) / 180) * 0.34;
      cockpitLookYaw += (targetApexYaw - cockpitLookYaw) * Math.min(1, frameDt * 7.5);

      // 3) Subtle surface vibration on gravel/offroad
      const vibAmp =
        physics.telemetry.surface === 'offroad'
          ? 0.016
          : physics.telemetry.surface === 'gravel'
          ? 0.009
          : 0.0018;
      const vibY = Math.sin(now * 0.045) * vibAmp * Math.min(1, physics.telemetry.speedKmh / 25);

      // Driver eye position inside Yaris XP90 (left-hand drive: +0.35m left = -right)
      const localLeft = 0.35 - headSwayX;
      const localFwd = -0.14 + headSwayZ;
      const cx = physics.x - rightX * localLeft + sinH * localFwd;
      const cz = physics.z - rightZ * localLeft + cosH * localFwd;
      const cy = physics.y + 1.19 + vibY;

      const lookHeading = physics.heading + cockpitLookYaw;
      const lookSin = Math.sin(lookHeading);
      const lookCos = Math.cos(lookHeading);

      camera.position.set(cx, cy, cz);
      // Slight horizon roll damping so pilot feels chassis roll without motion sickness
      camera.up.set(
        -rightX * Math.sin(physics.roll * 0.35),
        Math.cos(physics.roll * 0.35),
        -rightZ * Math.sin(physics.roll * 0.35)
      );
      camera.lookAt(cx + lookSin * 32, cy - Math.sin(physics.pitch) * 18 - 1.35, cz + lookCos * 32);
    } else if (mode === 'hood') {
      camera.up.set(0, 1, 0);
      const cx = physics.x + sinH * 0.72;
      const cz = physics.z + cosH * 0.72;
      const cy = physics.y + 1.18;
      camera.position.set(cx, cy, cz);
      camera.lookAt(cx + sinH * 35, cy - Math.sin(physics.pitch) * 16 - 0.6, cz + cosH * 35);
    } else {
      camera.up.set(0, 1, 0);
      const dist = mode === 'far' ? 8.8 : 6.0;
      const height = mode === 'far' ? 3.5 : 2.35;
      const desiredPos = new THREE.Vector3(
        physics.x - sinH * dist,
        physics.y + height,
        physics.z - cosH * dist
      );
      const minCamY = terrain.getHeightAt(desiredPos.x, desiredPos.z) + 1.1;
      if (desiredPos.y < minCamY) desiredPos.y = minCamY;

      const lerpAlpha = Math.min(1, frameDt * 9.5);
      camPosSmooth.lerp(desiredPos, lerpAlpha);
      const desiredLook = new THREE.Vector3(
        physics.x + sinH * 9.0,
        physics.y + 1.0,
        physics.z + cosH * 9.0
      );
      camLookSmooth.lerp(desiredLook, Math.min(1, frameDt * 12));
      camera.position.copy(camPosSmooth);
      camera.lookAt(camLookSmooth);
    }

    renderer.render(world.scene, camera);
    hud.update(physics.telemetry, specs, raceManager.status);
  };

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error(err);
  const statusEl = document.getElementById('loading-status');
  if (statusEl) statusEl.textContent = `Error al cargar el simulador: ${err.message}`;
});
