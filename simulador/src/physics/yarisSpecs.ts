import { ComputedVehicleSpecs, TuneState, UpgradeCategory, UpgradeState } from '../types';

export interface UpgradeOption {
  level: number;
  name: string;
  desc: string;
  deltaLabel: string;
}

export interface UpgradeCategoryDef {
  id: UpgradeCategory;
  label: string;
  group: 'Motor' | 'Plataforma' | 'Llantas' | 'Transmisión';
  options: UpgradeOption[];
}

export const UPGRADE_CATALOG: UpgradeCategoryDef[] = [
  {
    id: 'intake',
    label: 'Admisión',
    group: 'Motor',
    options: [
      { level: 0, name: 'Filtro de Aire Stock (1NZ-FE)', desc: 'Caja de aire original Toyota Yaris 2009.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Admisión Corta Sport (CAI)', desc: 'Mejor flujo de aire en altas RPM.', deltaLabel: '+6% Torque' },
      { level: 2, name: 'Múltiple de Admisión Competición', desc: 'Flujo optimizado para respuesta agresiva.', deltaLabel: '+12% Torque' },
    ],
  },
  {
    id: 'exhaust',
    label: 'Escape',
    group: 'Motor',
    options: [
      { level: 0, name: 'Escape Original Silencioso', desc: 'Sistema original con catalizador estándar.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Header 4-2-1 + Escape Sport', desc: 'Reduce contrapresión y aligera 5 kg.', deltaLabel: '+7% Torque, -5 kg' },
      { level: 2, name: 'Línea Completa Titanio Race', desc: 'Máximo flujo y sonido deportivo de 4 cilindros.', deltaLabel: '+13% Torque, -12 kg' },
    ],
  },
  {
    id: 'ecu',
    label: 'ECU / Levas',
    group: 'Motor',
    options: [
      { level: 0, name: 'ECU Stock Toyota (Corte 6,400 RPM)', desc: 'Mapa de fábrica conservador para 1NZ-FE.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Repro ECU Stage 1 (6,800 RPM)', desc: 'Ajuste VVT-i y avance de encendido para altura andina.', deltaLabel: '+9% Torque, 6800 RPM' },
      { level: 2, name: 'Árboles de Levas + ECU Race (7,400 RPM)', desc: 'Perfil agresivo en alta y respuesta instantánea.', deltaLabel: '+18% Torque, 7400 RPM' },
    ],
  },
  {
    id: 'aspiration',
    label: 'Inducción (Turbo)',
    group: 'Motor',
    options: [
      { level: 0, name: 'Atmosférico Natural (NA)', desc: 'Original 1.5L VVT-i. Pierde ~22% de potencia a 2,640 msnm.', deltaLabel: 'STOCK (NA)' },
      { level: 1, name: 'Kit Turbo Street (0.55 bar)', desc: 'Turbo pequeño de bajo lag. Compensa la altura de Salcedo.', deltaLabel: '+0.55 bar (+48%)' },
      { level: 2, name: 'Kit Turbo Race + Intercooler (1.05 bar)', desc: 'Preparación forjada de alto empuje en subidas.', deltaLabel: '+1.05 bar (+90%)' },
    ],
  },
  {
    id: 'brakes',
    label: 'Frenos',
    group: 'Plataforma',
    options: [
      { level: 0, name: 'Disco Delantero / Tambor Trasero', desc: 'Frenos originales Yaris 2009 Standard.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Conversión 4 Discos Ventilados Sport', desc: 'Mejor mordida y estabilidad en bajadas a Panzaleo.', deltaLabel: '+28% Frenado' },
      { level: 2, name: 'Kit Big-Brake 4 Pistones Race', desc: 'Discos ranurados de alta resistencia térmica.', deltaLabel: '+52% Frenado' },
    ],
  },
  {
    id: 'suspension',
    label: 'Suspensión',
    group: 'Plataforma',
    options: [
      { level: 0, name: 'MacPherson / Barra Torsión Stock', desc: 'Suave y cómoda, con balanceo notable en curva.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Espirales Progresivos + Amort. Sport', desc: 'Reduce 20mm altura y controla el cabeceo.', deltaLabel: '+45% Rigidez' },
      { level: 2, name: 'Coilovers Ajustables Race', desc: 'Centro de gravedad bajo y respuesta inmediata.', deltaLabel: '+95% Rigidez' },
    ],
  },
  {
    id: 'arb',
    label: 'Estabilizadoras',
    group: 'Plataforma',
    options: [
      { level: 0, name: 'Barras Estabilizadoras Stock', desc: 'Configuración subviradora segura de fábrica.', deltaLabel: 'STOCK' },
      { level: 1, name: 'Barras Antivuelco Sport (Del/Tras)', desc: 'Reduce inclinación lateral en curvas rápidas.', deltaLabel: '+55% Control Roll' },
      { level: 2, name: 'Barras Race Ajustables', desc: 'Permite ajustar balance subviraje/sobreviraje.', deltaLabel: '+110% Control Roll' },
    ],
  },
  {
    id: 'weight',
    label: 'Reducción Peso',
    group: 'Plataforma',
    options: [
      { level: 0, name: 'Interior Completo Stock (1,045 kg)', desc: 'Asientos, aislante y llanta de repuesto.', deltaLabel: '1,045 kg' },
      { level: 1, name: 'Aligeramiento Street (-75 kg)', desc: 'Asientos deportivos y retiro de peso auxiliar.', deltaLabel: '970 kg' },
      { level: 2, name: 'Jaula + Aligeramiento Race (-155 kg)', desc: 'Chasis aligerado de rally/circuito.', deltaLabel: '890 kg' },
    ],
  },
  {
    id: 'tires',
    label: 'Compuesto Llantas',
    group: 'Llantas',
    options: [
      { level: 0, name: 'All-Season Touring Stock', desc: 'Llantas económicas estándar (μ ≈ 0.94).', deltaLabel: 'STOCK' },
      { level: 1, name: 'Sport Summer Performance', desc: 'Mayor adherencia en asfalto seco y curvas.', deltaLabel: '+18% Agarre' },
      { level: 2, name: 'Semi-Slick Track (R-Compound)', desc: 'Agarre extremo en asfalto, sensible en tierra.', deltaLabel: '+36% Agarre' },
    ],
  },
  {
    id: 'tireWidth',
    label: 'Ancho Llantas',
    group: 'Llantas',
    options: [
      { level: 0, name: '185/60 R15 (Stock)', desc: 'Medida original Toyota Yaris 2009.', deltaLabel: '185 mm' },
      { level: 1, name: '205/50 R16 Sport', desc: 'Mayor huella de contacto y menor deriva.', deltaLabel: '205 mm' },
      { level: 2, name: '225/45 R16 Race', desc: 'Máxima tracción delantera en aceleración y curva.', deltaLabel: '225 mm' },
    ],
  },
  {
    id: 'transmission',
    label: 'Caja de Cambios',
    group: 'Transmisión',
    options: [
      { level: 0, name: 'Manual 5 Vel. C50 (Stock)', desc: 'Relaciones largas para economía en carretera.', deltaLabel: '5MT Stock' },
      { level: 1, name: 'Caja 5MT Relación Corta Sport', desc: 'Cambios más rápidos y mejor empuje en subidas.', deltaLabel: '5MT Corta' },
      { level: 2, name: 'Caja Secuencial 6 Vel. Race', desc: '6 marchas cerradas y cambios de 0.09s.', deltaLabel: '6MT Race' },
    ],
  },
  {
    id: 'differential',
    label: 'Diferencial FWD',
    group: 'Transmisión',
    options: [
      { level: 0, name: 'Diferencial Abierto Stock', desc: 'La rueda interior patina al acelerar fuerte en curva.', deltaLabel: 'Abierto' },
      { level: 1, name: 'LSD Mecánico 1.5 Vías', desc: 'Transfiere tracción al salir de curvas cerradas.', deltaLabel: 'LSD 1.5W' },
      { level: 2, name: 'LSD Race Ajustable', desc: 'Máxima tracción FWD con bloqueo regulable.', deltaLabel: 'LSD Race' },
    ],
  },
];

export function createStockUpgrades(): UpgradeState {
  return {
    intake: 0,
    exhaust: 0,
    ecu: 0,
    aspiration: 0,
    brakes: 0,
    suspension: 0,
    arb: 0,
    weight: 0,
    tires: 0,
    tireWidth: 0,
    transmission: 0,
    differential: 0,
  };
}

export function createStockTune(): TuneState {
  return {
    finalDrive: 3.72,
    brakeBias: 0.68,
    frontSpring: 1.0,
    rearSpring: 1.0,
    frontArb: 1.0,
    rearArb: 1.0,
    rideHeight: 0.0,
    diffLock: 0.45,
    absEnabled: true,
    tcsEnabled: true,
  };
}

// Authentic 2009 Toyota Yaris 1.5L 1NZ-FE normalized torque curve (RPM -> Nm at sea level)
// Peak: 140 Nm @ 4,200 rpm, 106 hp @ 6,000 rpm
const STOCK_1NZFE_CURVE: [number, number][] = [
  [800, 88],
  [1200, 104],
  [1800, 118],
  [2400, 128],
  [3000, 134],
  [3600, 138],
  [4200, 140],
  [4800, 137],
  [5400, 131],
  [6000, 125], // 125 Nm * 6000 / 9549 = 78.5 kW = 105.3 hp
  [6400, 114],
  [7000, 96],
  [7600, 76],
];

function sampleBaseTorque(rpm: number): number {
  if (rpm <= STOCK_1NZFE_CURVE[0][0]) return STOCK_1NZFE_CURVE[0][1];
  for (let i = 0; i < STOCK_1NZFE_CURVE.length - 1; i++) {
    const [r0, t0] = STOCK_1NZFE_CURVE[i];
    const [r1, t1] = STOCK_1NZFE_CURVE[i + 1];
    if (rpm <= r1) {
      const f = (rpm - r0) / (r1 - r0);
      return t0 + (t1 - t0) * f;
    }
  }
  return STOCK_1NZFE_CURVE[STOCK_1NZFE_CURVE.length - 1][1];
}

export function airDensityAtAltitude(altitudeM: number): number {
  // ISA barometric air density model: sea level = 1.225 kg/m^3
  return 1.225 * Math.exp(-Math.max(0, altitudeM) / 8500);
}

export function computeVehicleSpecs(up: UpgradeState, tune: TuneState): ComputedVehicleSpecs {
  // Weight
  const weightDrop = [0, 75, 155][up.weight] + [0, 5, 12][up.exhaust] - [0, 18, 28][up.aspiration];
  const massKg = Math.max(840, 1045 - weightDrop);

  // Engine multipliers
  const naMult =
    (1 + [0, 0.06, 0.12][up.intake]) *
    (1 + [0, 0.07, 0.13][up.exhaust]) *
    (1 + [0, 0.09, 0.18][up.ecu]);

  const redlineRpm = [6400, 6800, 7400][up.ecu];
  const maxBoostBar = [0, 0.55, 1.05][up.aspiration];

  const torqueAtRpm = (rpm: number, altitudeM: number, boostBar: number): number => {
    const base = sampleBaseTorque(rpm);
    // High-RPM breathing bonus with better ECU/cams/intake
    const highRpmBonus = rpm > 4500 ? 1 + (up.ecu * 0.06 + up.intake * 0.03) * ((rpm - 4500) / 2500) : 1;
    const rhoRatio = airDensityAtAltitude(altitudeM) / 1.225;
    // Naturally aspirated loses power linearly with air density (~22% loss at 2640m)
    // Turbocharged engine maintains manifold pressure much better at altitude!
    const effectiveDensityFactor =
      maxBoostBar > 0
        ? Math.min(1.0, rhoRatio + 0.14) * (1 + boostBar * 0.88)
        : rhoRatio;
    return base * naMult * highRpmBonus * effectiveDensityFactor;
  };

  // Evaluate peak HP at sea level and at Salcedo altitude (2,640 m)
  let peakHpSea = 0;
  let peakHpAlt = 0;
  let peakTqAlt = 0;
  for (let rpm = 1500; rpm <= redlineRpm; rpm += 100) {
    const tqSea = torqueAtRpm(rpm, 0, maxBoostBar);
    const tqAlt = torqueAtRpm(rpm, 2640, maxBoostBar);
    const hpSea = (tqSea * rpm) / 7127; // metric-ish mechanical hp (Nm * rpm / 7127)
    const hpAlt = (tqAlt * rpm) / 7127;
    if (hpSea > peakHpSea) peakHpSea = hpSea;
    if (hpAlt > peakHpAlt) peakHpAlt = hpAlt;
    if (tqAlt > peakTqAlt) peakTqAlt = tqAlt;
  }

  // Transmission ratios
  const gearRatios =
    up.transmission === 0
      ? [3.545, 1.904, 1.310, 0.969, 0.815] // Real Toyota C50 5-speed
      : up.transmission === 1
      ? [3.35, 2.05, 1.43, 1.08, 0.86]
      : [3.20, 2.15, 1.60, 1.25, 1.00, 0.81];

  const shiftTimeSec = [0.22, 0.14, 0.08][up.transmission];

  // Brakes
  const maxBrakeTorqueNm = [3400, 4350, 5200][up.brakes];

  // Suspension (N/m per wheel, Yaris stock is soft commuter ~23,000 N/m front, ~19,500 N/m rear)
  const suspMult = [1.0, 1.45, 1.95][up.suspension];
  const frontSpringK = 24000 * suspMult * tune.frontSpring;
  const rearSpringK = 20500 * suspMult * tune.rearSpring;
  const frontDamperC = 2800 * Math.sqrt(suspMult) * Math.sqrt(tune.frontSpring);
  const rearDamperC = 2450 * Math.sqrt(suspMult) * Math.sqrt(tune.rearSpring);

  const arbMult = [1.0, 1.55, 2.1][up.arb];
  const frontArbK = 14000 * arbMult * tune.frontArb;
  const rearArbK = 11000 * arbMult * tune.rearArb;

  const baseRideOffset = [0, -0.02, -0.035][up.suspension];
  const restLengthM = Math.max(0.24, 0.34 + baseRideOffset + tune.rideHeight);

  // Tires
  const compoundMu = [0.95, 1.12, 1.29][up.tires];
  const widthBonus = [1.0, 1.05, 1.10][up.tireWidth];
  const tireGripMu = compoundMu * widthBonus;
  const tireStiffnessB = [8.5, 10.5, 12.8][up.tires] * [1.0, 1.07, 1.14][up.tireWidth];
  const tireWidthMm = [185, 205, 225][up.tireWidth];

  // Differential
  const lsdLock = up.differential === 0 ? 0.0 : up.differential === 1 ? 0.45 : Math.max(0.2, tune.diffLock);

  // Ratings & Forza-like PI score
  const pwrRatio = peakHpAlt / (massKg / 1000); // hp/ton at 2640m
  const speed = Math.min(10, Math.max(2.5, 3.2 + (peakHpAlt - 75) / 28));
  const accel = Math.min(10, Math.max(2.5, 2.8 + (pwrRatio - 75) / 24 + up.transmission * 0.35 + (lsdLock > 0 ? 0.3 : 0)));
  const handling = Math.min(10, Math.max(3.0, 3.6 + (tireGripMu - 0.95) * 6.5 + up.suspension * 0.75 + up.arb * 0.4));
  const braking = Math.min(10, Math.max(3.0, 3.8 + up.brakes * 1.45 + (tireGripMu - 0.95) * 4.0));
  const launch = Math.min(10, Math.max(2.5, 3.0 + (tireGripMu - 0.95) * 4.5 + lsdLock * 1.4 + up.transmission * 0.4));

  const piScore = Math.round(
    260 + (peakHpAlt - 82) * 1.7 + (1045 - massKg) * 0.35 + (tireGripMu - 0.95) * 260 + up.suspension * 22 + up.brakes * 18 + up.transmission * 16 + up.differential * 14
  );
  const piClass =
    piScore < 500 ? 'D' : piScore < 600 ? 'C' : piScore < 700 ? 'B' : piScore < 800 ? 'A' : 'S1';

  return {
    massKg,
    frontWeightRatio: 0.61 - up.weight * 0.015,
    wheelbaseM: 2.46,  // Real 2009 Yaris XP90 wheelbase: 2,460 mm
    trackWidthM: 1.48, // Real 2009 Yaris track width: 1,480 mm
    cgHeightM: Math.max(0.42, 0.54 + baseRideOffset + tune.rideHeight * 0.7),
    wheelRadiusM: 0.301, // 185/60 R15
    dragCoeff: 0.29,
    frontalAreaM2: 2.13,
    downforceCoeff: 0.04 + up.suspension * 0.03,
    redlineRpm,
    idleRpm: 800,
    peakHpSeaLevel: Math.round(peakHpSea),
    peakHpAltitude: Math.round(peakHpAlt),
    peakTorqueNm: Math.round(peakTqAlt),
    maxBoostBar,
    gearRatios,
    reverseRatio: 3.25,
    finalDrive: tune.finalDrive,
    shiftTimeSec,
    maxBrakeTorqueNm,
    brakeBias: tune.brakeBias,
    frontSpringK,
    rearSpringK,
    frontDamperC,
    rearDamperC,
    frontArbK,
    rearArbK,
    restLengthM,
    tireGripMu,
    tireStiffnessB,
    tireWidthMm,
    lsdLock,
    piScore,
    piClass,
    ratings: {
      speed: Number(speed.toFixed(1)),
      handling: Number(handling.toFixed(1)),
      acceleration: Number(accel.toFixed(1)),
      braking: Number(braking.toFixed(1)),
      launch: Number(launch.toFixed(1)),
    },
    torqueAtRpm,
  };
}
