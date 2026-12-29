// Base procedural terrain: regions (city, mountains, forest, coast, countryside)
// and the un-modified height field. Roads and rivers are applied in terrain.ts.
import { fbm, lerp, noise2, ridged, smoothstep } from './noise';

export const MOUNTAIN_CENTER = { x: 2100, z: -1900 };
export const FOREST_CENTER = { x: -1400, z: -1000 };
export const SEA_LEVEL = 0;

export interface RegionWeights {
  city: number;
  mountain: number;
  forest: number;
  coast: number; // 1 = fully land, 0 = sea
  countryside: number;
}

/** Shoreline x position as a function of z. Sea lies west (negative x). */
export function coastX(z: number): number {
  return -2900 + 110 * fbm(z * 0.0009, 3.7, 3);
}

export function mountainWeight(x: number, z: number): number {
  const dx = x - MOUNTAIN_CENTER.x;
  const dz = z - MOUNTAIN_CENTER.z;
  const d = Math.sqrt(dx * dx + dz * dz) + 260 * noise2(x * 0.001 + 4, z * 0.001 - 2);
  return 1 - smoothstep(650, 1650, d);
}

export function forestWeight(x: number, z: number): number {
  const dx = x - FOREST_CENTER.x;
  const dz = z - FOREST_CENTER.z;
  const d = Math.sqrt(dx * dx + dz * dz) + 220 * noise2(x * 0.0013 - 9, z * 0.0013 + 3);
  return 1 - smoothstep(700, 1500, d);
}

export function cityWeight(x: number, z: number): number {
  const d = Math.sqrt(x * x + z * z);
  return 1 - smoothstep(420, 760, d);
}

export function regionWeights(x: number, z: number): RegionWeights {
  const city = cityWeight(x, z);
  const mountain = mountainWeight(x, z);
  const forest = forestWeight(x, z);
  const coast = smoothstep(-60, 90, x - coastX(z));
  const countryside = Math.max(0, 1 - city - mountain * 0.8 - forest * 0.8);
  return { city, mountain, forest, coast, countryside };
}

/** Human readable region name for HUD and map. */
export function regionName(x: number, z: number): string {
  const w = regionWeights(x, z);
  if (w.coast < 0.5) return 'Pacific Coast';
  if (w.city > 0.5) return 'Downtown Metro';
  if (w.mountain > 0.5) return 'Highland Peaks';
  if (w.forest > 0.5) return 'Greenwood Forest';
  return 'Rolling Countryside';
}

/** Height field without roads/rivers. */
export function baseHeight(x: number, z: number): number {
  let h = 4 + 16 * fbm(x * 0.0011, z * 0.0011, 4) + 4 * fbm(x * 0.005 + 50, z * 0.005, 3);
  const m = mountainWeight(x, z);
  if (m > 0) {
    const r = ridged(x * 0.0016, z * 0.0016, 5);
    h += m * (40 + 520 * Math.pow(Math.max(0, r), 1.7));
  }
  const f = forestWeight(x, z);
  if (f > 0) h += f * 7 * fbm(x * 0.004 + 7, z * 0.004, 3);

  // Forest lakes: basins that fall below sea level and show water.
  if (f > 0.3) {
    const ln = noise2(x * 0.0018 + 11, z * 0.0018 - 5);
    const lake = smoothstep(0.3, 0.42, ln) * smoothstep(0.3, 0.7, f);
    h = lerp(h, -4.5, lake);
  }

  const city = cityWeight(x, z);
  h = lerp(h, 2.5, city);

  // Coast & ocean floor.
  const s = x - coastX(z);
  const landT = smoothstep(-60, 90, s);
  const seaFloor = -6 - 22 * smoothstep(0, 1000, -s);
  h = lerp(seaFloor, h, landT);
  return h;
}

export function biomeName(x: number, z: number): string {
  return regionName(x, z);
}
