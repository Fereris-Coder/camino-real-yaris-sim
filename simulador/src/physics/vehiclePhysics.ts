import {
  ComputedVehicleSpecs,
  SurfaceType,
  TuneState,
  VehicleTelemetry,
  WheelTelemetry,
} from '../types';
import { TerrainSystem } from './terrain';
import { airDensityAtAltitude } from './yarisSpecs';

export interface ControlInputs {
  throttle: number;  // 0..1
  brake: number;     // 0..1
  steer: number;     // -1 (left) .. +1 (right)
  handbrake: number; // 0..1
  isAnalog?: boolean;
}

const SURFACE_MU: Record<SurfaceType, number> = {
  asphalt: 1.04,  // Crisp dry asphalt grip
  rural: 0.86,    // Dusty rural pavement
  gravel: 0.60,   // Loose Andean gravel (noticeable slide!)
  offroad: 0.42,  // Grass / dirt field (dramatic grip drop & bog-down!)
};

const SURFACE_ROLL_RES: Record<SurfaceType, number> = {
  asphalt: 0.012,
  rural: 0.022,
  gravel: 0.052,
  offroad: 0.118, // Nearly 10x rolling resistance off-road so leaving asphalt immediately bogs the Yaris!
};

const AMBIENT_TEMP_C = 16.0;

/**
 * Rock-Solid Commercial-Grade 120Hz Vehicle Dynamics Engine (2009 Toyota Yaris XP90)
 *
 * Uses unconditionally-stable implicit wheel-slip dynamics (zero numerical oscillation!),
 * Pacejka combined-slip tire model with real tire temperatures (°C) & brake thermal fade,
 * asymmetric bump/rebound suspension, Front/Rear Anti-Roll Bars, dynamic weight transfer,
 * Salcedo 2,640m altitude air density correction, and natural FWD handling with ESC/ABS/TCS.
 */
export class VehiclePhysics {
  public specs: ComputedVehicleSpecs;
  public tune: TuneState;

  // World position & orientation:
  // Forward = (+sin(h), 0, +cos(h)), Right = (-cos(h), 0, +sin(h))
  public x = 0;
  public y = 0;
  public z = 0;
  public heading = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public yawRate = 0;

  // Chassis spring-damper pitch & roll dynamics
  public pitch = 0;
  public roll = 0;
  private pitchVel = 0;
  private rollVel = 0;

  // Drivetrain state
  public rpm = 800;
  public gear = 1; // -1 = R, 0 = N, 1..N = forward
  public autoShift = true;
  private shiftTimer = 0;
  public boostBar = 0;
  public wheelSpinAngle = 0;
  public steerAngleRad = 0;

  // Per-wheel dynamic states (FL, FR, RL, RR)
  private wheelOmega: [number, number, number, number] = [0, 0, 0, 0];
  private wheelTempC: [number, number, number, number] = [42, 42, 42, 42];
  private brakeTempC = 65;
  private prevCompression: [number, number, number, number] = [0.42, 0.42, 0.42, 0.42];
  private absPulsePhase = 0;

  // Smoothed accelerations for weight transfer & telemetry
  private gLon = 0;
  private gLat = 0;
  private prevVLong = 0;

  public wheelTel: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
  public telemetry: VehicleTelemetry;

  constructor(specs: ComputedVehicleSpecs, tune: TuneState) {
    this.specs = specs;
    this.tune = tune;

    const emptyWheel = (): WheelTelemetry => ({
      compression: 0.42,
      loadN: 2500,
      slipRatio: 0,
      slipAngleDeg: 0,
      tempC: 42,
      omegaRadS: 0,
      surface: 'asphalt',
      skidIntensity: 0,
      worldY: 0,
      worldX: 0,
      worldZ: 0,
    });
    this.wheelTel = [emptyWheel(), emptyWheel(), emptyWheel(), emptyWheel()];
    this.telemetry = this.buildTelemetry(0, 0, 0, 0, 2640, 0, 0.94, 'Camino Real', 'asphalt', false, false);
  }

  public updateConfig(specs: ComputedVehicleSpecs, tune: TuneState): void {
    this.specs = specs;
    this.tune = tune;
    if (this.gear > specs.gearRatios.length) {
      this.gear = specs.gearRatios.length;
    }
  }

  public resetAt(x: number, z: number, headingRad: number, terrain: TerrainSystem): void {
    const g = terrain.sampleGround(x, z);
    this.x = x;
    this.z = z;
    this.y = g.height;
    this.heading = headingRad;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.rpm = this.specs.idleRpm;
    this.gear = 1;
    this.boostBar = 0;
    this.gLon = 0;
    this.gLat = 0;
    this.prevVLong = 0;
    this.shiftTimer = 0;
    this.steerAngleRad = 0;
    this.wheelOmega = [0, 0, 0, 0];
    this.wheelTempC = [48, 48, 48, 48];
    this.brakeTempC = 65;
  }

  public shiftUp(): void {
    if (this.gear < this.specs.gearRatios.length) {
      this.gear = this.gear === -1 ? 1 : this.gear + 1;
      this.shiftTimer = this.specs.shiftTimeSec;
    }
  }

  public shiftDown(): void {
    if (this.gear > -1) {
      this.gear = this.gear === 1 ? -1 : this.gear - 1;
      this.shiftTimer = this.specs.shiftTimeSec;
      this.rpm = Math.min(this.specs.redlineRpm - 300, this.rpm + 900);
    }
  }

  private tireTempGripFactor(tempC: number): number {
    if (tempC < 55) return 0.96 + 0.06 * Math.max(0, (tempC - 16) / 39);
    if (tempC <= 95) return 1.02;
    return Math.max(0.86, 1.02 - ((tempC - 95) / 45) * 0.16);
  }

  public step(dt: number, inputs: ControlInputs, terrain: TerrainSystem): void {
    const s = this.specs;
    const gAcc = 9.81;
    this.absPulsePhase += dt * 38;

    // 1. Local basis vectors
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const fwdX = sinH;
    const fwdZ = cosH;
    const rightX = -cosH;
    const rightZ = sinH;

    const vLong = this.vx * fwdX + this.vz * fwdZ;
    const vLat = this.vx * rightX + this.vz * rightZ;
    const speedMs = Math.hypot(vLong, vLat);
    const speedKmh = speedMs * 3.6;

    // 2. Progressive, confidence-inspiring steering (smooth at highway speeds, responsive in tight turns)
    const maxSteerRad = (30 * Math.PI) / 180 / (1 + speedMs * 0.062);
    let desiredSteer = inputs.steer * maxSteerRad;
    if (!inputs.isAnalog && speedMs > 6 && Math.abs(vLat) > 0.8) {
      // Natural self-aligning pneumatic trail assist for keyboard driving
      const driftAngle = Math.atan2(vLat, Math.max(4, Math.abs(vLong)));
      desiredSteer += Math.max(-0.22, Math.min(0.22, driftAngle * 0.42));
    }
    const steerRate = inputs.isAnalog ? 14.0 : inputs.steer === 0 ? 12.0 : 5.2;
    this.steerAngleRad += (desiredSteer - this.steerAngleRad) * Math.min(1, steerRate * dt);

    // 3. Sample real DEM topography at all 4 wheels + center
    const halfWB = s.wheelbaseM * 0.5;
    const halfTR = s.trackWidthM * 0.5;
    const wheelOffsets: [number, number][] = [
      [-halfTR, halfWB],  // FL
      [halfTR, halfWB],   // FR
      [-halfTR, -halfWB], // RL
      [halfTR, -halfWB],  // RR
    ];

    const centerSample = terrain.sampleGround(this.x, this.z);
    const altitudeM = centerSample.altitudeM;
    const airRho = airDensityAtAltitude(altitudeM);

    // Real terrain slope capped to realistic road grades (±11%) so DEM grid artifacts never throw the car
    const slopeForwardSin = Math.max(-0.11, Math.min(0.11, -(centerSample.normalX * fwdX + centerSample.normalZ * fwdZ)));
    const slopeRightSin = Math.max(-0.08, Math.min(0.08, -(centerSample.normalX * rightX + centerSample.normalZ * rightZ)));
    const terrainPitch = Math.asin(slopeForwardSin);
    const terrainRoll = Math.asin(slopeRightSin);

    // 4. Suspension + Anti-Roll Bar + Dynamic Weight Transfer
    const totalWeight = s.massKg * gAcc;
    const frontStatic = totalWeight * s.frontWeightRatio;
    const rearStatic = totalWeight * (1 - s.frontWeightRatio);

    const lonTransfer = (s.massKg * (this.gLon * gAcc + gAcc * slopeForwardSin) * s.cgHeightM) / s.wheelbaseM;
    const frontTotal = Math.max(totalWeight * 0.24, Math.min(totalWeight * 0.76, frontStatic - lonTransfer));
    const rearTotal = Math.max(totalWeight * 0.24, Math.min(totalWeight * 0.76, rearStatic + lonTransfer));

    const frontRollStiff = s.frontSpringK + s.frontArbK * 1.4;
    const rearRollStiff = s.rearSpringK + s.rearArbK * 1.4;
    const rollDistF = frontRollStiff / (frontRollStiff + rearRollStiff);
    const totalLatTransfer = (s.massKg * (this.gLat * gAcc + gAcc * slopeRightSin) * s.cgHeightM) / s.trackWidthM;

    const downforceN = 0.5 * airRho * s.downforceCoeff * s.frontalAreaM2 * speedMs * speedMs;
    const baseWheelLoads: [number, number, number, number] = [
      Math.max(450, frontTotal * 0.5 - totalLatTransfer * rollDistF + downforceN * 0.25),
      Math.max(450, frontTotal * 0.5 + totalLatTransfer * rollDistF + downforceN * 0.25),
      Math.max(450, rearTotal * 0.5 - totalLatTransfer * (1 - rollDistF) + downforceN * 0.25),
      Math.max(450, rearTotal * 0.5 + totalLatTransfer * (1 - rollDistF) + downforceN * 0.25),
    ];

    let avgWheelY = 0;
    const wheelSurfaces: SurfaceType[] = [];
    const wheelLoads: [number, number, number, number] = [...baseWheelLoads];
    const wheelInContact: [boolean, boolean, boolean, boolean] = [true, true, true, true];
    let wheelsOnGround = 0;
    let totalVerticalSpringForce = 0;

    // Real unilateral 4-wheel suspension: springs ONLY push UP when compressed, NEVER pull car down!
    // Going fast over a crest genuinely launches the Yaris airborne with parabolic gravity & landing compression!
    const maxDroopM = 0.19; // real Yaris MacPherson/torsion-beam full wheel droop
    for (let i = 0; i < 4; i++) {
      const [ox, oz] = wheelOffsets[i];
      const wx = this.x + rightX * ox + fwdX * oz;
      const wz = this.z + rightZ * ox + fwdZ * oz;
      const ws = terrain.sampleGround(wx, wz);
      wheelSurfaces.push(ws.surface);
      avgWheelY += ws.height * 0.25;

      // Wheel hub vertical clearance above ground (0 = static ride height, > maxDroopM = AIRBORNE!)
      const hubClearance = this.y - ws.height;
      const springK = i < 2 ? s.frontSpringK : s.rearSpringK;
      const damperC = i < 2 ? s.frontDamperC : s.rearDamperC;

      if (hubClearance > maxDroopM) {
        // Wheel is genuinely AIRBORNE! Zero normal load, zero tire grip, full suspension droop!
        wheelInContact[i] = false;
        wheelLoads[i] = 0;
        this.prevCompression[i] += (0.0 - this.prevCompression[i]) * Math.min(1, 14 * dt);
      } else {
        wheelInContact[i] = true;
        wheelsOnGround++;

        // Compression from droop (0 = just touching, ~0.42 = static ride, 1.0 = full bump stop)
        const rawComp = Math.max(0.02, Math.min(1.0, (maxDroopM - hubClearance) / (maxDroopM + 0.16)));
        const compVel = (rawComp - this.prevCompression[i]) / dt;
        // Asymmetric damping: rebound (extending) is 1.5x stiffer than bump to absorb landings cleanly!
        const dampMult = compVel >= 0 ? 1.0 : 1.5;

        // Progressive rubber bump-stop force when landing hard from a jump!
        const bumpStop = rawComp > 0.80 ? (rawComp - 0.80) * springK * 1.15 : 0;
        const springSupport = Math.max(0, (maxDroopM - hubClearance) * springK * 0.55 + bumpStop - this.vy * damperC * 0.45 * dampMult);
        totalVerticalSpringForce += springSupport;

        // Dynamic landing load multiplier (peaks smoothly on touchdown, settles to baseWheelLoads)
        const landingImpulse = Math.max(0, -this.vy) * s.massKg * 0.85;
        wheelLoads[i] = Math.max(
          250,
          baseWheelLoads[i] + Math.max(-900, Math.min(1600, compVel * damperC * 0.03)) + landingImpulse
        );
        this.prevCompression[i] += (rawComp - this.prevCompression[i]) * Math.min(1, 24 * dt);
      }

      this.wheelTel[i].compression = this.prevCompression[i];
      this.wheelTel[i].loadN = wheelLoads[i];
      this.wheelTel[i].surface = ws.surface;
      this.wheelTel[i].worldY = ws.height;
      this.wheelTel[i].worldX = wx;
      this.wheelTel[i].worldZ = wz;
    }

    // Anti-Roll Bar load transfer (only when both wheels on the axle are in ground contact)
    if (wheelInContact[0] && wheelInContact[1]) {
      const frontArbDelta = (this.prevCompression[0] - this.prevCompression[1]) * s.frontArbK * 0.06;
      wheelLoads[0] = Math.max(250, wheelLoads[0] + frontArbDelta);
      wheelLoads[1] = Math.max(250, wheelLoads[1] - frontArbDelta);
    }
    if (wheelInContact[2] && wheelInContact[3]) {
      const rearArbDelta = (this.prevCompression[2] - this.prevCompression[3]) * s.rearArbK * 0.06;
      wheelLoads[2] = Math.max(250, wheelLoads[2] + rearArbDelta);
      wheelLoads[3] = Math.max(250, wheelLoads[3] - rearArbDelta);
    }

    // 5. Drivetrain: Gearbox, Clutch, Turbo Spool, 1NZ-FE Altitude Torque
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    }

    if (this.autoShift && this.shiftTimer <= 0) {
      if (this.gear === -1 && inputs.throttle > 0.1 && vLong > -0.6) {
        this.gear = 1;
      } else if (this.gear === 1 && inputs.brake > 0.4 && vLong < 0.35 && inputs.throttle < 0.05) {
        this.gear = -1;
      } else if (this.gear > 0) {
        if (this.rpm > s.redlineRpm * 0.91 && this.gear < s.gearRatios.length && inputs.throttle > 0.25) {
          this.shiftUp();
        } else if (this.rpm < s.redlineRpm * 0.34 && this.gear > 1) {
          this.shiftDown();
        }
      }
    }

    const gearRatio =
      this.gear === -1
        ? -s.reverseRatio
        : this.gear === 0
        ? 0
        : s.gearRatios[Math.min(s.gearRatios.length - 1, this.gear - 1)];
    const totalRatio = gearRatio * s.finalDrive;

    let effThrottle = inputs.throttle;
    let effBrake = inputs.brake;
    if (this.autoShift && this.gear === -1) {
      effThrottle = inputs.brake;
      effBrake = inputs.throttle;
    }

    // Automatic Hill-Hold: when stopped/nearly stopped and not pressing throttle, car NEVER rolls downhill!
    const hillHoldActive = speedMs < 0.8 && effThrottle < 0.05;

    // Smooth coupled RPM from wheel speed + clutch launch slip
    const avgRoadOmega = vLong / s.wheelRadiusM;
    const drivenOmega = (this.wheelOmega[0] + this.wheelOmega[1]) * 0.5;
    const effectiveOmega = Math.abs(drivenOmega) > Math.abs(avgRoadOmega) ? drivenOmega : avgRoadOmega;
    const wheelDrivenRpm = Math.abs((effectiveOmega * totalRatio * 60) / (2 * Math.PI));
    const clutchSlip = this.gear === 0 || this.shiftTimer > 0 || Math.abs(vLong) < 2.8;

    if (clutchSlip) {
      const launchRpm = s.idleRpm + effThrottle * (s.redlineRpm - s.idleRpm) * 0.52;
      const targetRpm = Math.max(launchRpm, wheelDrivenRpm);
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 11.0 * dt);
    } else {
      const targetRpm = Math.max(s.idleRpm, wheelDrivenRpm);
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 20.0 * dt);
    }

    let revCut = 1.0;
    if (this.rpm >= s.redlineRpm) {
      this.rpm = s.redlineRpm - 50;
      revCut = 0.0;
    }

    // Turbo spool
    if (s.maxBoostBar > 0) {
      const spoolFactor = Math.max(0, Math.min(1, (this.rpm - 1850) / 2200));
      const targetBoost = effThrottle > 0.15 && this.shiftTimer <= 0 ? s.maxBoostBar * spoolFactor * effThrottle : -0.15;
      const rate = targetBoost > this.boostBar ? 3.8 : 10.0;
      this.boostBar += (targetBoost - this.boostBar) * Math.min(1, rate * dt);
    } else {
      this.boostBar = 0;
    }

    const rawEngineTorque = s.torqueAtRpm(this.rpm, altitudeM, Math.max(0, this.boostBar));
    const driveThrottle = this.shiftTimer > 0 ? 0 : effThrottle * revCut;
    const engineBrakingTorque = -16 * (this.rpm / s.redlineRpm) * (1 - driveThrottle);
    const netEngineTorque = driveThrottle * rawEngineTorque + engineBrakingTorque;
    const drivetrainEff = 0.89;
    const totalDriveTorque = this.gear === 0 ? 0 : netEngineTorque * totalRatio * drivetrainEff;

    // 6. Unconditionally-Stable Per-Wheel Tire Forces (ZERO omega oscillation!)
    let totalFx = 0;
    let totalFz = 0;
    let totalYawTorque = 0;
    let absActive = false;
    let tcsActive = false;

    // Brake thermal fade model
    const brakeFadeStart = s.maxBrakeTorqueNm > 4800 ? 560 : s.maxBrakeTorqueNm > 4000 ? 450 : 330;
    const brakeFadeFactor =
      this.brakeTempC > brakeFadeStart
        ? Math.max(0.65, 1.0 - ((this.brakeTempC - brakeFadeStart) / 260) * 0.35)
        : 1.0;
    if (effBrake > 0.05 && speedMs > 1.0) {
      this.brakeTempC = Math.min(680, this.brakeTempC + effBrake * speedMs * 1.9 * dt);
    } else {
      this.brakeTempC = Math.max(45, this.brakeTempC - (this.brakeTempC - 45) * (0.04 + speedMs * 0.004) * dt);
    }

    // Real LSD vs Open Diff front torque split
    const flCap = wheelLoads[0] * SURFACE_MU[wheelSurfaces[0]] * s.tireGripMu;
    const frCap = wheelLoads[1] * SURFACE_MU[wheelSurfaces[1]] * s.tireGripMu;
    let flDriveShare = 0.5;
    let frDriveShare = 0.5;
    if (s.lsdLock > 0.05) {
      const sumCap = flCap + frCap + 1;
      const lsdTargetL = flCap / sumCap;
      flDriveShare = 0.5 + (lsdTargetL - 0.5) * s.lsdLock;
      frDriveShare = 1 - flDriveShare;
    }

    for (let i = 0; i < 4; i++) {
      if (!wheelInContact[i]) {
        // Airborne wheel: zero ground force, free-spins down slowly (or revs freely if driven!)
        this.wheelTel[i].slipRatio = 0;
        this.wheelTel[i].slipAngleDeg = 0;
        this.wheelTel[i].skidIntensity = 0;
        continue;
      }
      const isFront = i < 2;
      const [ox, oz] = wheelOffsets[i];
      const fzLoad = wheelLoads[i];
      const surfMu = SURFACE_MU[wheelSurfaces[i]];
      const tempFactor = this.tireTempGripFactor(this.wheelTempC[i]);
      const camberPenalty = 1.0 - Math.min(0.06, Math.abs(this.roll) * (s.frontSpringK > 35000 ? 0.22 : 0.55));
      const loadSens = 1.0 - 0.038 * Math.min(2, fzLoad / 3200);
      const axleGripMult = isFront ? 1.0 : 1.08; // Stable FWD Yaris rear axle grip!
      const maxTireForce = fzLoad * s.tireGripMu * surfMu * loadSens * tempFactor * camberPenalty * axleGripMult;

      let wSteer = 0;
      if (isFront) {
        const innerBoost = (i === 0 && this.steerAngleRad < 0) || (i === 1 && this.steerAngleRad > 0) ? 1.05 : 0.96;
        const gravelKick =
          (wheelSurfaces[i] === 'gravel' || wheelSurfaces[i] === 'offroad') && speedMs > 5
            ? Math.sin(this.x * 1.2 + this.z * 1.0) * 0.01
            : 0;
        wSteer = this.steerAngleRad * innerBoost + gravelKick;
      }

      // Exact 2D rigid-body wheel velocity
      const wVx = vLat - this.yawRate * oz;
      const wVz = vLong + this.yawRate * ox;

      const cosS = Math.cos(wSteer);
      const sinS = Math.sin(wSteer);
      const wheelLongV = wVz * cosS + wVx * sinS;
      const wheelLatV = wVx * cosS - wVz * sinS;

      // Desired longitudinal force from engine (FWD)
      let driveForce = 0;
      if (isFront && this.gear !== 0) {
        const share = i === 0 ? flDriveShare : frDriveShare;
        driveForce = (totalDriveTorque * share) / s.wheelRadiusM;
        if (s.lsdLock < 0.05) {
          const minFrontCap = Math.min(flCap, frCap) * 1.12;
          if (Math.abs(driveForce) > minFrontCap) {
            driveForce = Math.sign(driveForce) * minFrontCap;
          }
        }
      }

      // Brake + handbrake force
      const brakeBiasShare = isFront ? s.brakeBias * 0.5 : (1 - s.brakeBias) * 0.5;
      let brakeForceMag = (effBrake * s.maxBrakeTorqueNm * brakeFadeFactor * brakeBiasShare) / s.wheelRadiusM;
      if (!isFront && inputs.handbrake > 0.05) {
        brakeForceMag += (inputs.handbrake * 3200) / s.wheelRadiusM;
      }

      let brakeForce = 0;
      if (Math.abs(wheelLongV) > 0.18) {
        brakeForce = -Math.sign(wheelLongV) * brakeForceMag;
      } else if (brakeForceMag > 0 && Math.abs(driveForce) < brakeForceMag) {
        brakeForce = -driveForce - wheelLongV * 700;
      }

      // Pulsing ABS prevents wheel lockup & preserves steering control under heavy braking
      if (this.tune.absEnabled && effBrake > 0.2 && inputs.handbrake < 0.1 && Math.abs(brakeForce) > maxTireForce * 0.90) {
        const pulse = 0.84 + 0.08 * Math.sin(this.absPulsePhase + i);
        brakeForce = Math.sign(brakeForce) * maxTireForce * pulse;
        absActive = true;
      }

      // TCS prevents excess front wheelspin while keeping brisk acceleration
      if (this.tune.tcsEnabled && isFront && driveThrottle > 0.2 && Math.abs(driveForce) > maxTireForce * 0.92) {
        driveForce = Math.sign(driveForce) * maxTireForce * 0.90;
        tcsActive = true;
      }

      let fLong = driveForce + brakeForce;
      const crr = SURFACE_ROLL_RES[wheelSurfaces[i]];
      if (Math.abs(wheelLongV) > 0.05) {
        fLong -= Math.sign(wheelLongV) * crr * fzLoad;
      }

      // Analytical unconditionally-stable wheel angular velocity & true longitudinal slip ratio!
      const roadOmega = wheelLongV / s.wheelRadiusM;
      const overload = Math.abs(fLong) > maxTireForce ? (Math.abs(fLong) - maxTireForce) / maxTireForce : 0;
      const slipDir = Math.sign(fLong);
      const targetOmega = roadOmega + slipDir * overload * 18.0;
      this.wheelOmega[i] += (targetOmega - this.wheelOmega[i]) * Math.min(1, 24 * dt);

      // Pacejka Magic Formula for Lateral Force
      const denomV = Math.max(Math.abs(wheelLongV), 2.4);
      const slipAngle = Math.atan2(wheelLatV, denomV);
      const By = s.tireStiffnessB;
      const Cy = 1.42;
      const Ey = -0.25;
      const by = By * slipAngle;
      let fLat = -maxTireForce * Math.sin(Cy * Math.atan(by - Ey * (by - Math.atan(by))));

      if (!isFront && inputs.handbrake > 0.1) {
        fLat *= 1 - inputs.handbrake * 0.72;
      }
      if (speedMs < 1.5) {
        fLat *= speedMs / 1.5;
      }

      // Combined-slip Friction Ellipse (always preserves steering feel!)
      const combinedMag = Math.hypot(fLong, fLat);
      let slipRatio = overload;
      if (combinedMag > maxTireForce && combinedMag > 1) {
        const scale = maxTireForce / combinedMag;
        slipRatio = Math.min(1.0, (combinedMag - maxTireForce) / maxTireForce);
        fLong *= scale;
        fLat *= scale;
      }

      // Realistic Tire Thermal Update
      const slipSpeedLong = Math.abs(this.wheelOmega[i] * s.wheelRadiusM - wheelLongV);
      const slipSpeedLat = Math.abs(wheelLatV);
      const frictionPowerW = Math.abs(fLong) * slipSpeedLong + Math.abs(fLat) * slipSpeedLat;
      const heatRate = frictionPowerW * 0.0005;
      const coolRate = (this.wheelTempC[i] - AMBIENT_TEMP_C) * (0.016 + speedMs * 0.0012);
      this.wheelTempC[i] = Math.max(AMBIENT_TEMP_C, Math.min(135, this.wheelTempC[i] + (heatRate - coolRate) * dt));

      // Rotate wheel forces back to car-local frame
      const carFx = fLat * cosS + fLong * sinS;
      const carFz = fLong * cosS - fLat * sinS;

      totalFx += carFx;
      totalFz += carFz;
      totalYawTorque += -carFx * oz + carFz * ox;

      const slipDeg = Math.abs((slipAngle * 180) / Math.PI);
      const skid = Math.min(
        1,
        Math.max(
          Math.max(0, (slipRatio - 0.12) * 2.0),
          Math.max(0, (slipDeg - 8.5) / 14) * (speedMs > 4 ? 1 : 0)
        )
      );

      this.wheelTel[i].slipRatio = slipRatio;
      this.wheelTel[i].slipAngleDeg = slipDeg;
      this.wheelTel[i].tempC = this.wheelTempC[i];
      this.wheelTel[i].omegaRadS = this.wheelOmega[i];
      this.wheelTel[i].skidIntensity = skid;
    }

    // 7. Aerodynamic Drag & Realistic Topographic Slope Gravity
    const aeroDrag = 0.5 * airRho * s.dragCoeff * s.frontalAreaM2 * vLong * Math.abs(vLong);
    // Hill-hold cancels slope gravity when stationary without throttle!
    const slopeGravityLong = hillHoldActive ? 0 : -s.massKg * gAcc * slopeForwardSin * 0.65;
    const slopeGravityLat = hillHoldActive ? 0 : -s.massKg * gAcc * slopeRightSin * 0.5;

    totalFz += -aeroDrag + slopeGravityLong;
    totalFx += slopeGravityLat;

    // 8. Integrate Linear & Angular Velocities + Subtle ESC Stability Damping
    const aLong = totalFz / s.massKg;
    const aLat = totalFx / s.massKg;
    const izz = s.massKg * (s.wheelbaseM * s.wheelbaseM + s.trackWidthM * s.trackWidthM) * 0.28;
    const yawAcc = totalYawTorque / izz;

    let newVLong = vLong + aLong * dt;
    let newVLat = vLat + aLat * dt;

    if (hillHoldActive) {
      newVLong *= 0.80;
      newVLat *= 0.70;
      this.yawRate *= 0.70;
    }

    this.yawRate += yawAcc * dt;
    // Natural yaw damping (and extra stability when TCS/ESC is on & handbrake is off)
    const yawDamp = this.tune.tcsEnabled && inputs.handbrake < 0.1 ? 3.2 : 1.8;
    this.yawRate *= 1 - Math.min(0.45, yawDamp * dt);
    this.yawRate = Math.max(-2.8, Math.min(2.8, this.yawRate));

    this.heading += this.yawRate * dt;

    const nSin = Math.sin(this.heading);
    const nCos = Math.cos(this.heading);
    this.vx = newVLong * nSin - newVLat * nCos;
    this.vz = newVLong * nCos + newVLat * nSin;

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    const clamped = terrain.clampToBounds(this.x, this.z);
    if (clamped.clamped) {
      this.x = clamped.x;
      this.z = clamped.z;
      this.vx *= -0.25;
      this.vz *= -0.25;
    }

    // True Unilateral Vertical Dynamics: Gravity + Upward-only Suspension Springs!
    // When cresting a hill at high speed, vy launches the Yaris cleanly off the road and lands smoothly!
    const netVerticalAcc = (totalVerticalSpringForce - s.massKg * gAcc) / s.massKg;
    this.vy += netVerticalAcc * dt;
    this.y += this.vy * dt;

    // Hard chassis skid-plate floor limit (never clips through asphalt on massive jump landings!)
    if (this.y < avgWheelY - 0.09) {
      this.y = avgWheelY - 0.09;
      if (this.vy < 0) this.vy *= -0.12; // tiny damped rubber bump-stop rebound
    }
    // Keep car settled smoothly on flat road when all 4 wheels are on ground and vertical speed is tiny
    if (wheelsOnGround === 4 && Math.abs(this.vy) < 0.15 && Math.abs(this.y - avgWheelY) < 0.06) {
      this.y += (avgWheelY - this.y) * Math.min(1, 18 * dt);
    }

    // 9. Pitch & Roll spring-damper animation
    const instGLon = (newVLong - this.prevVLong) / (dt * gAcc);
    this.prevVLong = newVLong;
    this.gLon += (Math.max(-2.5, Math.min(2.5, instGLon)) - this.gLon) * Math.min(1, 10 * dt);
    const instGLat = (aLat - this.yawRate * vLong) / gAcc;
    this.gLat += (Math.max(-2.5, Math.min(2.5, instGLat)) - this.gLat) * Math.min(1, 10 * dt);

    const pitchStiff = (s.frontSpringK + s.rearSpringK) / 44000;
    const rollStiff = (s.frontArbK + s.rearArbK + s.frontSpringK * 0.5) / 37000;
    const targetPitch = terrainPitch - (this.gLon * 0.036) / pitchStiff;
    const targetRoll = terrainRoll + (this.gLat * 0.058) / rollStiff;

    this.pitchVel += ((targetPitch - this.pitch) * 68 - this.pitchVel * 12) * dt;
    this.rollVel += ((targetRoll - this.roll) * 72 - this.rollVel * 12.5) * dt;
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;

    this.wheelSpinAngle += (vLong / s.wheelRadiusM) * dt;

    const wheelHp = Math.max(0, (netEngineTorque * drivetrainEff * this.rpm) / 7127);
    const slopePct = Math.tan(terrainPitch) * 100;

    this.telemetry = this.buildTelemetry(
      speedKmh,
      effThrottle,
      effBrake,
      inputs.handbrake,
      altitudeM,
      slopePct,
      airRho,
      centerSample.roadName,
      centerSample.surface,
      absActive,
      tcsActive,
      netEngineTorque,
      wheelHp
    );
  }

  private buildTelemetry(
    speedKmh: number,
    throttle: number,
    brake: number,
    handbrake: number,
    altitudeM: number,
    slopePct: number,
    airDensity: number,
    roadName: string,
    surface: SurfaceType,
    absActive: boolean,
    tcsActive: boolean,
    engineTorqueNm = 0,
    wheelHp = 0
  ): VehicleTelemetry {
    return {
      speedKmh,
      rpm: this.rpm,
      redlineRpm: this.specs.redlineRpm,
      gear: this.gear,
      throttle,
      brake,
      handbrake,
      steerAngleDeg: (this.steerAngleRad * 180) / Math.PI,
      boostBar: Math.max(0, this.boostBar),
      engineTorqueNm,
      wheelHp,
      gLat: this.gLat,
      gLon: this.gLon,
      altitudeM,
      slopePct,
      airDensity,
      roadName,
      surface,
      absActive,
      tcsActive,
      autoShift: this.autoShift,
      pitchRad: this.pitch,
      rollRad: this.roll,
      headingRad: this.heading,
      x: this.x,
      y: this.y,
      z: this.z,
      wheels: this.wheelTel,
    };
  }
}
