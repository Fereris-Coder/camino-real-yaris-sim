import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ComputedVehicleSpecs, UpgradeState, VehicleTelemetry } from '../types';

/**
 * Loads the Blender 4.5 Subdivision-Surface 2009 Toyota Yaris (XP90) Super White (.glb)
 * and binds its named Blender nodes (Yaris_BodyGroup, Wheel_FL..RR, SteeringWheel,
 * Yaris_Spoiler, PBR materials) directly to the 120Hz vehicle physics engine,
 * plus overlays the live 3D center speedometer/RPM cluster inside the cockpit!
 */
export class YarisModel {
  public readonly root = new THREE.Group();
  public bodyGroup: THREE.Object3D = new THREE.Group();
  private readonly wheelPivots: THREE.Group[] = [];
  private readonly wheelSpinNodes: THREE.Object3D[] = [];
  private steeringWheel: THREE.Object3D | null = null;
  private spoilerNode: THREE.Object3D | null = null;
  private brakeLightMats: THREE.MeshStandardMaterial[] = [];
  private rimMats: THREE.MeshStandardMaterial[] = [];
  private windshieldMats: THREE.MeshStandardMaterial[] = [];

  // Live 3D Cockpit Instrument Cluster (2009 Yaris signature center gauges!)
  private readonly dashCanvas: HTMLCanvasElement;
  private readonly dashCtx: CanvasRenderingContext2D;
  private readonly dashTex: THREE.CanvasTexture;
  private readonly gaugeFaceMesh: THREE.Mesh;
  private dashFrameSkip = 0;

  private pendingUpgrades: { up: UpgradeState; specs: ComputedVehicleSpecs } | null = null;
  private inCockpitState = false;

  constructor() {
    this.root.add(this.bodyGroup);

    // Grounded soft contact shadow directly under the Yaris
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 128;
    shCanvas.height = 256;
    const shCtx = shCanvas.getContext('2d')!;
    const grad = shCtx.createRadialGradient(64, 128, 22, 64, 128, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    shCtx.fillStyle = grad;
    shCtx.fillRect(0, 0, 128, 256);
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.18, 4.38),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(shCanvas),
        transparent: true,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.045, 0);
    this.root.add(contactShadow);

    // Live 3D Center Instrument Cluster mesh (attached to bodyGroup)
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 256;
    this.dashCanvas.height = 128;
    this.dashCtx = this.dashCanvas.getContext('2d')!;
    this.dashTex = new THREE.CanvasTexture(this.dashCanvas);
    this.gaugeFaceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.13),
      new THREE.MeshBasicMaterial({ map: this.dashTex })
    );
    this.gaugeFaceMesh.position.set(0.015, 1.01, 0.535);
    this.gaugeFaceMesh.rotation.y = Math.PI + 0.18;
    this.bodyGroup.add(this.gaugeFaceMesh);
    this.drawDashboard(0, 800, 6400, 1);

    // Load Blender 4.5 GLB asset
    this.loadBlenderGlb();
  }

  private loadBlenderGlb(): void {
    const loader = new GLTFLoader();
    loader.load(
      '/models/yaris_2009.glb',
      (gltf) => {
        const scene = gltf.scene;

        // Enable shadows & collect named PBR materials for live brake lights, rims, and cockpit glass
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              const std = mat as THREE.MeshStandardMaterial;
              if (!std || !std.name) continue;
              if (std.name.includes('Taillight')) this.brakeLightMats.push(std);
              if (std.name.includes('AlloyRim')) this.rimMats.push(std);
              if (std.name.includes('Windshield')) {
                std.transparent = true;
                this.windshieldMats.push(std);
              }
              if (std.name.includes('SuperWhite')) {
                std.envMapIntensity = 1.45;
              }
            }
          }
        });

        // Attach body group
        const glbBody = scene.getObjectByName('Yaris_BodyGroup');
        if (glbBody) {
          this.bodyGroup.add(glbBody);
          this.steeringWheel = glbBody.getObjectByName('SteeringWheel') || null;
          this.spoilerNode = glbBody.getObjectByName('Yaris_Spoiler') || null;
          if (this.spoilerNode) this.spoilerNode.visible = false;
        } else {
          this.bodyGroup.add(scene);
        }

        // Bind the 4 independent Blender wheel nodes (FL, FR, RL, RR) into steering pivots
        const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
        for (const wName of wheelNames) {
          const wObj = scene.getObjectByName(wName);
          if (wObj) {
            const pivot = new THREE.Group();
            pivot.position.copy(wObj.position);
            wObj.position.set(0, 0, 0);
            pivot.add(wObj);
            this.root.add(pivot);
            this.wheelPivots.push(pivot);
            this.wheelSpinNodes.push(wObj);
          }
        }

        // Apply any queued upgrades or cockpit state
        if (this.pendingUpgrades) {
          this.applyUpgradesVisual(this.pendingUpgrades.up, this.pendingUpgrades.specs);
        }
        this.setCockpitMode(this.inCockpitState);
        console.log('[Camino Real] Loaded Blender 4.5 GLB: yaris_2009.glb');
      },
      undefined,
      (err) => {
        console.error('[Camino Real] Failed to load /models/yaris_2009.glb:', err);
      }
    );
  }

  public setCockpitMode(inCockpit: boolean): void {
    this.inCockpitState = inCockpit;
    for (const mat of this.windshieldMats) {
      mat.opacity = inCockpit ? 0.06 : 0.42;
      mat.needsUpdate = true;
    }
  }

  public applyUpgradesVisual(up: UpgradeState, specs: ComputedVehicleSpecs): void {
    this.pendingUpgrades = { up, specs };
    const widthScale = specs.tireWidthMm / 185;
    for (const w of this.wheelSpinNodes) {
      w.scale.set(widthScale, 1, 1);
    }
    const rimHex = up.tires === 2 || up.brakes === 2 ? 0xc28e4e : up.tires === 1 || up.suspension >= 1 ? 0x3a404a : 0xd4dbe4;
    for (const mat of this.rimMats) {
      mat.color.setHex(rimHex);
    }
    if (this.spoilerNode) {
      this.spoilerNode.visible = up.suspension === 2 || up.weight === 2;
    }
  }

  private drawDashboard(speedKmh: number, rpm: number, redline: number, gear: number): void {
    const ctx = this.dashCtx;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 256, 128);

    const frac = Math.min(1, rpm / Math.max(7000, redline + 600));
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(68, 70, 44, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    ctx.strokeStyle = rpm > redline - 500 ? '#ff2e63' : '#ff9900';
    ctx.beginPath();
    ctx.arc(68, 70, 44, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(gear === -1 ? 'R' : gear === 0 ? 'N' : String(gear), 68, 77);
    ctx.font = '600 11px sans-serif';
    ctx.fillStyle = '#9aa7b8';
    ctx.fillText('RPM', 68, 102);

    ctx.fillStyle = '#00e5a0';
    ctx.font = '800 44px monospace';
    ctx.fillText(String(Math.round(speedKmh)), 184, 76);
    ctx.fillStyle = '#9aa7b8';
    ctx.font = '600 12px sans-serif';
    ctx.fillText('KM/H · YARIS', 184, 100);

    this.dashTex.needsUpdate = true;
  }

  public sync(tel: VehicleTelemetry, wheelSpinAngle: number, inCockpit = false): void {
    this.root.position.set(tel.x, tel.y, tel.z);
    this.root.rotation.set(0, tel.headingRad, 0);

    this.bodyGroup.rotation.x = tel.pitchRad;
    this.bodyGroup.rotation.z = tel.rollRad;

    const brakeIntensity = tel.brake > 0.05 ? 3.2 : 0.75;
    for (const mat of this.brakeLightMats) {
      mat.emissiveIntensity = brakeIntensity;
    }

    if (this.steeringWheel) {
      this.steeringWheel.rotation.z = ((tel.steerAngleDeg * Math.PI) / 180) * 6.0;
    }

    const steerRad = -(tel.steerAngleDeg * Math.PI) / 180;
    for (let i = 0; i < this.wheelPivots.length; i++) {
      if (i < 2) {
        this.wheelPivots[i].rotation.y = steerRad;
      }
      // Realistic suspension travel: wheels hang down in full droop when airborne (comp=0)
      // and tuck up into the wheel arch on heavy jump landings (comp=1)!
      const compOffset = (tel.wheels[i].compression - 0.42) * 0.22;
      this.wheelPivots[i].position.y = 0.301 + compOffset;
      this.wheelSpinNodes[i].rotation.x = wheelSpinAngle;
    }

    if (inCockpit) {
      this.dashFrameSkip = (this.dashFrameSkip + 1) % 3;
      if (this.dashFrameSkip === 0) {
        this.drawDashboard(tel.speedKmh, tel.rpm, tel.redlineRpm, tel.gear);
      }
    }
  }
}
