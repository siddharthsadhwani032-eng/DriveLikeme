// Vehicle catalogue: physical parameters, handling characteristics and visual style.
export type CarStyle = 'coupe' | 'suv' | 'hatch' | 'hyper';
export type Drivetrain = 'RWD' | 'AWD' | 'FWD';

export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  style: CarStyle;
  length: number;
  width: number;
  wheelRadius: number;
  wheelbase: number;
  track: number;
  mass: number; // kg
  powerKw: number;
  peakTorque: number; // Nm
  peakTorqueRpm: number;
  idleRpm: number;
  redlineRpm: number;
  gearRatios: number[];
  finalDrive: number;
  reverseRatio: number;
  drivetrain: Drivetrain;
  brakeForce: number; // Nm per wheel at full pedal
  grip: number; // tyre peak friction
  steerMax: number; // rad at low speed
  suspStiffness: number;
  suspDamping: number;
  dragCoef: number; // Cd*A approx
  comHeight: number;
  paint: number;
  accent: number;
  fuelCapacity: number; // litres
  stats: { speed: number; accel: number; handling: number; braking: number };
}

export const CARS: CarSpec[] = [
  {
    id: 'raptor',
    name: 'Raptor GT',
    tagline: 'Rear-drive sports coupe with razor-sharp turn-in.',
    style: 'coupe',
    length: 4.5,
    width: 1.92,
    wheelRadius: 0.35,
    wheelbase: 2.7,
    track: 1.62,
    mass: 1380,
    powerKw: 380,
    peakTorque: 560,
    peakTorqueRpm: 4200,
    idleRpm: 900,
    redlineRpm: 7400,
    gearRatios: [3.6, 2.4, 1.8, 1.4, 1.1, 0.92],
    finalDrive: 3.2,
    reverseRatio: 3.2,
    drivetrain: 'RWD',
    brakeForce: 3800,
    grip: 1.22,
    steerMax: 0.6,
    suspStiffness: 52000,
    suspDamping: 4200,
    dragCoef: 0.7,
    comHeight: 0.42,
    paint: 0xc0182a,
    accent: 0x111111,
    fuelCapacity: 65,
    stats: { speed: 0.82, accel: 0.86, handling: 0.9, braking: 0.8 },
  },
  {
    id: 'titan',
    name: 'Titan XL',
    tagline: 'Heavy all-wheel-drive SUV with commanding grip.',
    style: 'suv',
    length: 4.9,
    width: 2.0,
    wheelRadius: 0.4,
    wheelbase: 2.9,
    track: 1.72,
    mass: 2150,
    powerKw: 290,
    peakTorque: 620,
    peakTorqueRpm: 2600,
    idleRpm: 800,
    redlineRpm: 6400,
    gearRatios: [3.9, 2.3, 1.55, 1.15, 0.87],
    finalDrive: 3.7,
    reverseRatio: 3.4,
    drivetrain: 'AWD',
    brakeForce: 4600,
    grip: 1.12,
    steerMax: 0.5,
    suspStiffness: 60000,
    suspDamping: 6000,
    dragCoef: 0.95,
    comHeight: 0.6,
    paint: 0x1d2b4a,
    accent: 0xbfc5cc,
    fuelCapacity: 80,
    stats: { speed: 0.6, accel: 0.62, handling: 0.6, braking: 0.7 },
  },
  {
    id: 'nova',
    name: 'Nova Hyper',
    tagline: 'Mid-engine hypercar. Brutal acceleration, twitchy handling.',
    style: 'hyper',
    length: 4.6,
    width: 2.05,
    wheelRadius: 0.37,
    wheelbase: 2.65,
    track: 1.7,
    mass: 1450,
    powerKw: 600,
    peakTorque: 650,
    peakTorqueRpm: 6000,
    idleRpm: 1000,
    redlineRpm: 8500,
    gearRatios: [3.2, 2.2, 1.7, 1.36, 1.12, 0.95],
    finalDrive: 3.0,
    reverseRatio: 2.9,
    drivetrain: 'RWD',
    brakeForce: 4800,
    grip: 1.32,
    steerMax: 0.55,
    suspStiffness: 65000,
    suspDamping: 5200,
    dragCoef: 0.6,
    comHeight: 0.36,
    paint: 0xf0b400,
    accent: 0x0b0b0b,
    fuelCapacity: 70,
    stats: { speed: 0.95, accel: 0.97, handling: 0.75, braking: 0.9 },
  },
  {
    id: 'metro',
    name: 'Metro Hatch',
    tagline: 'Nimble front-drive hatchback. Friendly and forgiving.',
    style: 'hatch',
    length: 3.95,
    width: 1.76,
    wheelRadius: 0.31,
    wheelbase: 2.45,
    track: 1.5,
    mass: 1150,
    powerKw: 150,
    peakTorque: 240,
    peakTorqueRpm: 4000,
    idleRpm: 850,
    redlineRpm: 6900,
    gearRatios: [3.7, 2.2, 1.5, 1.12, 0.92],
    finalDrive: 3.9,
    reverseRatio: 3.5,
    drivetrain: 'FWD',
    brakeForce: 2800,
    grip: 1.0,
    steerMax: 0.62,
    suspStiffness: 42000,
    suspDamping: 3600,
    dragCoef: 0.72,
    comHeight: 0.5,
    paint: 0xf2c230,
    accent: 0x222222,
    fuelCapacity: 50,
    stats: { speed: 0.5, accel: 0.55, handling: 0.78, braking: 0.6 },
  },
];

export function carById(id: string): CarSpec {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}
