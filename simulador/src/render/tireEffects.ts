import * as THREE from 'three';
import { VehicleTelemetry } from '../types';

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
}

/**
 * High-efficiency ring-buffered tire skid marks & smoke/dust particles
 * driven directly by each wheel's real Pacejka slip & surface type.
 */
export class TireEffects {
  private readonly skidMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly maxSkids = 360;
  private readonly maxPuffs = 96;
  private skidCursor = 0;
  private puffCursor = 0;
  private skidTimer = 0;
  private puffTimer = 0;
  private readonly puffs: Puff[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly colorTmp = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const skidGeo = new THREE.PlaneGeometry(0.24, 0.72);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x111317,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.maxSkids);
    this.skidMesh.frustumCulled = false;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxSkids; i++) {
      this.skidMesh.setMatrixAt(i, zeroMat);
    }
    scene.add(this.skidMesh);

    const puffGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xd9d2c5,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, this.maxPuffs);
    this.puffMesh.frustumCulled = false;
    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffMesh.setMatrixAt(i, zeroMat);
      this.puffs.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 10, maxAge: 1, size: 0 });
    }
    scene.add(this.puffMesh);
  }

  public update(dt: number, tel: VehicleTelemetry): void {
    this.skidTimer += dt;
    this.puffTimer += dt;

    let skidDirty = false;
    if (this.skidTimer >= 0.025 && tel.speedKmh > 6) {
      this.skidTimer = 0;
      for (let i = 0; i < 4; i++) {
        const w = tel.wheels[i];
        if (w.skidIntensity > 0.28) {
          this.dummy.position.set(w.worldX, w.worldY + 0.04, w.worldZ);
          this.dummy.rotation.set(0, tel.headingRad, 0);
          this.dummy.scale.set(1, 1, 1 + Math.min(1.5, tel.speedKmh * 0.015));
          this.dummy.updateMatrix();
          this.skidMesh.setMatrixAt(this.skidCursor, this.dummy.matrix);
          this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
          skidDirty = true;
        }
      }
    }
    if (skidDirty) {
      this.skidMesh.instanceMatrix.needsUpdate = true;
    }

    // Spawn dust on gravel/offroad or white tire smoke on asphalt high slip
    if (this.puffTimer >= 0.045 && tel.speedKmh > 8) {
      this.puffTimer = 0;
      for (let i = 0; i < 4; i++) {
        const w = tel.wheels[i];
        const isDirt = w.surface === 'gravel' || w.surface === 'offroad';
        if ((isDirt && tel.speedKmh > 14) || w.skidIntensity > 0.42) {
          const p = this.puffs[this.puffCursor];
          p.x = w.worldX + (Math.random() - 0.5) * 0.25;
          p.y = w.worldY + 0.16;
          p.z = w.worldZ + (Math.random() - 0.5) * 0.25;
          p.vx = (Math.random() - 0.5) * 1.2;
          p.vy = 0.7 + Math.random() * 0.9;
          p.vz = (Math.random() - 0.5) * 1.2;
          p.age = 0;
          p.maxAge = 0.55 + Math.random() * 0.35;
          p.size = isDirt ? 1.15 : 0.85;
          this.colorTmp.setHex(isDirt ? 0xb59f7e : 0xe8edf2);
          this.puffMesh.setColorAt(this.puffCursor, this.colorTmp);
          this.puffCursor = (this.puffCursor + 1) % this.maxPuffs;
        }
      }
      if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
    }

    // Animate existing puffs
    for (let i = 0; i < this.maxPuffs; i++) {
      const p = this.puffs[i];
      if (p.age < p.maxAge) {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const life = p.age / p.maxAge;
        const sc = p.size * (0.5 + life * 2.1) * (1 - life);
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(life * 2, life * 3, 0);
        this.dummy.scale.setScalar(Math.max(0.001, sc));
        this.dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
      } else if (p.size > 0) {
        p.size = 0;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
      }
    }
    this.puffMesh.instanceMatrix.needsUpdate = true;
  }
}
