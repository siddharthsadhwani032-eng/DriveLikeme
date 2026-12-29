// Map data that does not depend on a running game: road polylines and a height/region
// shaded map image covering the whole explorable world. Used by the minimap and world map.
import { heightAt } from './terrain';
import { regionWeights } from './terrainBase';
import { lerp } from './noise';
import { getRoadNetwork } from './roadNetwork';

export interface RoadLine {
  type: string;
  pts: Float32Array; // x,z pairs
}

export const MAP_EXTENT = 4300;

let lines: RoadLine[] | null = null;
export function getRoadLines(): RoadLine[] {
  if (lines) return lines;
  const net = getRoadNetwork();
  lines = net.edges.map((e) => {
    const step = 3;
    const n = Math.ceil(e.samples.length / step) + 1;
    const arr = new Float32Array(n * 2);
    let k = 0;
    for (let i = 0; i < e.samples.length; i += step) {
      arr[k++] = e.samples[i].x;
      arr[k++] = e.samples[i].z;
    }
    const last = e.samples[e.samples.length - 1];
    arr[k++] = last.x;
    arr[k++] = last.z;
    return { type: e.type, pts: arr.subarray(0, k) };
  });
  return lines;
}

let mapCanvas: HTMLCanvasElement | null = null;
/** Shaded world map image; (-E,-E) top-left to (E,E) bottom-right, +X right, +Z down. */
export function getMapImage(): HTMLCanvasElement {
  if (mapCanvas) return mapCanvas;
  const N = 220;
  const cv = document.createElement('canvas');
  cv.width = N;
  cv.height = N;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const ext = MAP_EXTENT;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -ext + (i / (N - 1)) * ext * 2;
      const z = -ext + (j / (N - 1)) * ext * 2;
      const h = heightAt(x, z);
      const w = regionWeights(x, z);
      let r: number;
      let g: number;
      let b: number;
      if (h < 0) {
        const d = Math.min(1, -h / 20);
        r = lerp(42, 16, d);
        g = lerp(100, 56, d);
        b = lerp(146, 112, d);
      } else if (w.city > 0.4) {
        r = 150;
        g = 150;
        b = 154;
      } else if (h > 260) {
        const t = Math.min(1, (h - 260) / 200);
        r = lerp(150, 236, t);
        g = lerp(140, 236, t);
        b = lerp(122, 240, t);
      } else if (w.coast < 0.5 && h < 4) {
        r = 208;
        g = 188;
        b = 132;
      } else if (w.mountain > 0.4) {
        r = 120;
        g = 116;
        b = 102;
      } else if (w.forest > 0.4) {
        r = 46;
        g = 94;
        b = 48;
      } else {
        const sh = 0.85 + Math.min(0.25, h / 120);
        r = 112 * sh;
        g = 152 * sh;
        b = 72 * sh;
      }
      const o = (j * N + i) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  mapCanvas = cv;
  return cv;
}
