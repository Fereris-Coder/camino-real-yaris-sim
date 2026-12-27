export type SurfaceType = 'asphalt' | 'rural' | 'gravel' | 'offroad';

export interface RoadSegment {
  id: number;
  name: string;
  ref: string;
  type: string;
  surface: string;
  width: number;
  points: [number, number][];
}

export interface WaterPolygon {
  id: number;
  name: string;
  points: [number, number][];
}

export interface Landmark {
  name: string;
  x: number;
  z: number;
  kind: 'start' | 'landmark' | 'finish' | 'water';
}

export interface MapMeta {
  name: string;
  region: string;
  centerLat: number;
  centerLon: number;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  widthMeters: number;
  depthMeters: number;
  cols: number;
  rows: number;
  minElevation: number;
  maxElevation: number;
  meanElevation: number;
  baseElevation: number;
}

export interface MapData {
  meta: MapMeta;
  elevations: number[][];
  roads: RoadSegment[];
  waters: WaterPolygon[];
  landmarks: Landmark[];
}

export type UpgradeCategory =
  | 'intake'
  | 'exhaust'
  | 'ecu'
  | 'aspiration'
  | 'brakes'
  | 'suspension'
  | 'arb'
  | 'weight'
  | 'tires'
  | 'tireWidth'
  | 'transmission'
  | 'differential';

export interface UpgradeState {
  intake: number;       // 0 stock, 1 sport, 2 race
  exhaust: number;      // 0 stock, 1 sport, 2 race
  ecu: number;          // 0 stock, 1 sport, 2 race
  aspiration: number;   // 0 NA stock, 1 low-boost turbo (0.55 bar), 2 race turbo (1.05 bar)
  brakes: number;       // 0 stock (front disc/rear drum), 1 sport 4-disc, 2 race big-brake
  suspension: number;   // 0 stock commuter, 1 sport springs, 2 race coilovers
  arb: number;          // 0 stock, 1 sport, 2 race adjustable
  weight: number;       // 0 stock (1045kg), 1 street strip (-75kg), 2 race strip (-155kg)
  tires: number;        // 0 stock all-season, 1 sport summer, 2 semi-slick
  tireWidth: number;    // 0 185mm, 1 205mm, 2 225mm
  transmission: number; // 0 stock 5MT, 1 sport close-ratio 5MT, 2 race 6MT
  differential: number; // 0 stock open, 1 1.5-way LSD, 2 race 2-way LSD
}

export interface TuneState {
  finalDrive: number;      // 3.10 .. 4.80 (stock 3.72)
  brakeBias: number;       // 0.50 .. 0.80 front (stock 0.68)
  frontSpring: number;     // 0.70 .. 1.60 multiplier
  rearSpring: number;      // 0.70 .. 1.60 multiplier
  frontArb: number;        // 0.60 .. 1.80 multiplier
  rearArb: number;         // 0.60 .. 1.80 multiplier
  rideHeight: number;      // -0.045 .. +0.020 m offset
  diffLock: number;        // 0.0 .. 1.0 (only effective with LSD)
  absEnabled: boolean;
  tcsEnabled: boolean;
}

export interface ComputedVehicleSpecs {
  massKg: number;
  frontWeightRatio: number;
  wheelbaseM: number;
  trackWidthM: number;
  cgHeightM: number;
  wheelRadiusM: number;
  dragCoeff: number;
  frontalAreaM2: number;
  downforceCoeff: number;
  redlineRpm: number;
  idleRpm: number;
  peakHpSeaLevel: number;
  peakHpAltitude: number;
  peakTorqueNm: number;
  maxBoostBar: number;
  gearRatios: number[]; // index 0 = 1st gear ...
  reverseRatio: number;
  finalDrive: number;
  shiftTimeSec: number;
  maxBrakeTorqueNm: number;
  brakeBias: number;
  frontSpringK: number;
  rearSpringK: number;
  frontDamperC: number;
  rearDamperC: number;
  frontArbK: number;
  rearArbK: number;
  restLengthM: number;
  tireGripMu: number;
  tireStiffnessB: number;
  tireWidthMm: number;
  lsdLock: number;
  piScore: number;
  piClass: string;
  ratings: {
    speed: number;
    handling: number;
    acceleration: number;
    braking: number;
    launch: number;
  };
  torqueAtRpm: (rpm: number, altitudeM: number, boostBar: number) => number;
}

export interface WheelTelemetry {
  compression: number; // 0..1
  loadN: number;
  slipRatio: number;
  slipAngleDeg: number;
  tempC: number;       // real tire surface temperature (°C)
  omegaRadS: number;   // individual wheel angular velocity
  surface: SurfaceType;
  skidIntensity: number; // 0..1
  worldY: number;
  worldX: number;
  worldZ: number;
}

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..6 = forward
  throttle: number;
  brake: number;
  handbrake: number;
  steerAngleDeg: number;
  boostBar: number;
  engineTorqueNm: number;
  wheelHp: number;
  gLat: number;
  gLon: number;
  altitudeM: number;
  slopePct: number;
  airDensity: number;
  roadName: string;
  surface: SurfaceType;
  absActive: boolean;
  tcsActive: boolean;
  autoShift: boolean;
  pitchRad: number;
  rollRad: number;
  headingRad: number;
  x: number;
  y: number;
  z: number;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry]; // FL, FR, RL, RR
}

export interface RaceCheckpoint {
  x: number;
  z: number;
  radius: number;
}

export interface RaceEvent {
  id: string;
  name: string;
  subtitle: string;
  distanceKm: number;
  elevationGainM: number;
  startHeadingRad: number;
  checkpoints: RaceCheckpoint[];
}
