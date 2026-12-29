// Final terrain height and surface colour. Applies road flattening, tunnel covers and
// river carving on top of the base procedural field.
import { hash2, lerp, noise2, smoothstep, fbm } from './noise';
import { baseHeight, regionWeights } from './terrainBase';
import { getRoadNetwork, riverInfo } from './roadNetwork';

export const RIVER_BED = -3.2;
export const TUNNEL_ROOF = 7.0;

export function heightAt(x: number, z: number): number {
  let h = baseHeight(x, z);

  const ri = riverInfo(x, z);
  const rInner = ri.w * 0.5;
  if (ri.d < rInner + 28) {
    h = lerp(h, RIVER_BED, 1 - smoothstep(rInner, rInner + 26, ri.d));
  }

  const near = getRoadNetwork().nearest(x, z, 46);
  if (near) {
    const s = near.sample;
    const d = near.d;
    if (!s.bridge) {
      const infl = 1 - smoothstep(s.hw + 1.5, s.hw + 14, d);
      h = lerp(h, s.y, infl);
    }
    if (s.cover > 0) {
      const ci = s.cover * (1 - smoothstep(s.hw + 1, s.hw + 6, d));
      h = Math.max(h, lerp(h, s.y + TUNNEL_ROOF, ci));
    }
  }
  return h;
}

// ---------------------------------------------------------------------------
// Colour. Palette values are sRGB-ish and converted to linear for vertex colours.
const lin = (v: number) => Math.pow(v, 2.2);
const C = {
  grassLush: [0.2, 0.4, 0.12],
  grassDry: [0.45, 0.5, 0.2],
  wheat: [0.62, 0.52, 0.24],
  greenField: [0.28, 0.48, 0.18],
  brownField: [0.4, 0.3, 0.18],
  forestFloor: [0.13, 0.2, 0.08],
  rock: [0.4, 0.38, 0.35],
  rockDark: [0.26, 0.25, 0.24],
  snow: [0.88, 0.9, 0.93],
  sand: [0.76, 0.68, 0.5],
  pavement: [0.3, 0.3, 0.31],
  park: [0.22, 0.38, 0.14],
  mud: [0.3, 0.24, 0.16],
};

function mix(a: number[], b: number[], t: number): number[] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

const FIELD_PALETTE = [C.wheat, C.greenField, C.brownField, C.grassDry, C.greenField];

/** Vertex colour (linear) for a terrain point. */
export function terrainColor(x: number, z: number, h: number, ny: number, out: Float32Array, o: number): void {
  const w = regionWeights(x, z);
  const n = noise2(x * 0.02, z * 0.02) * 0.5 + 0.5;
  const detail = fbm(x * 0.08, z * 0.08, 2) * 0.5 + 0.5;
  let c = C.grassLush;

  // Countryside fields: rectangular patches.
  if (w.countryside > 0.05) {
    const cs = 90;
    const cx = Math.floor(x / cs);
    const cz = Math.floor(z / cs);
    const f = FIELD_PALETTE[Math.floor(hash2(cx * 1.3, cz * 2.7) * FIELD_PALETTE.length)];
    const fieldMix = smoothstep(0.35, 0.6, hash2(cx * 7.1 + 3, cz * 3.3));
    const base = mix(C.grassDry, f, fieldMix * 0.85);
    c = mix(c, base, w.countryside);
  }
  if (w.forest > 0.05) c = mix(c, mix(C.forestFloor, C.grassLush, n), w.forest);
  if (w.city > 0.05) c = mix(c, mix(C.pavement, C.park, smoothstep(0.55, 0.7, n)), w.city);
  if (w.mountain > 0.05) c = mix(c, mix(C.grassDry, C.rockDark, smoothstep(0.2, 0.9, ny < 0.8 ? 1 : 0)), w.mountain * 0.5);

  // Rock on steep slopes & high altitudes.
  const slope = 1 - ny;
  const rockT = smoothstep(0.35, 0.6, slope) + smoothstep(170, 260, h) * 0.6;
  c = mix(c, mix(C.rock, C.rockDark, detail), Math.min(1, rockT));

  // Snow on the highest peaks.
  const snowT = smoothstep(380, 470, h + 25 * (n - 0.5)) * smoothstep(0.45, 0.7, ny);
  c = mix(c, C.snow, snowT);

  // Beaches and riverbanks.
  const sandT = smoothstep(3.5, 0.8, h) * smoothstep(0.1, 0.5, w.coast);
  c = mix(c, C.sand, sandT);
  if (h < 0.3) c = mix(c, C.mud, 0.6);

  out[o] = lin(c[0]);
  out[o + 1] = lin(c[1]);
  out[o + 2] = lin(c[2]);
}
