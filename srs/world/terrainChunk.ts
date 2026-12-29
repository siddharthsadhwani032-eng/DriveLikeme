// Terrain chunk generation: height grid, normals, vertex colours, LOD geometry and
// physics heightfield data. Coordinates are absolute world coordinates.
import * as THREE from 'three';
import { heightAt, terrainColor } from './terrain';
import { CHUNK_SIZE, COLLIDER_SEGS, TERRAIN_SEGS } from './constants';

export interface TerrainGrid {
  ox: number;
  oz: number;
  n: number; // segments per side at LOD0
  h: Float32Array; // (n+1)^2, index = i * (n+1) + j  (i = z row, j = x column)
  ny: Float32Array; // normal y
  nx: Float32Array;
  nz: Float32Array;
  col: Float32Array; // linear rgb (n+1)^2 * 3
  minH: number;
  maxH: number;
}

export function computeTerrainGrid(ox: number, oz: number, n = TERRAIN_SEGS): TerrainGrid {
  const m = n + 1;
  const cell = CHUNK_SIZE / n;
  const h = new Float32Array(m * m);
  const nx = new Float32Array(m * m);
  const ny = new Float32Array(m * m);
  const nz = new Float32Array(m * m);
  const col = new Float32Array(m * m * 3);
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      const x = ox + j * cell;
      const z = oz + i * cell;
      const v = heightAt(x, z);
      h[i * m + j] = v;
      if (v < minH) minH = v;
      if (v > maxH) maxH = v;
    }
  }
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      const jl = Math.max(0, j - 1);
      const jr = Math.min(m - 1, j + 1);
      const il = Math.max(0, i - 1);
      const ir = Math.min(m - 1, i + 1);
      const dhx = (h[i * m + jr] - h[i * m + jl]) / ((jr - jl) * cell);
      const dhz = (h[ir * m + j] - h[il * m + j]) / ((ir - il) * cell);
      // normal = normalize(-dh/dx, 1, -dh/dz)
      const len = Math.sqrt(dhx * dhx + 1 + dhz * dhz);
      const k = i * m + j;
      nx[k] = -dhx / len;
      ny[k] = 1 / len;
      nz[k] = -dhz / len;
      terrainColor(ox + j * cell, oz + i * cell, h[k], ny[k], col, k * 3);
    }
  }
  return { ox, oz, n, h, ny, nx, nz, col, minH, maxH };
}

/** Builds a BufferGeometry at a coarser step (1 = full LOD0 resolution). */
export function buildTerrainGeometry(g: TerrainGrid, step: number): THREE.BufferGeometry {
  const m = g.n + 1;
  const segs = Math.max(1, Math.floor(g.n / step));
  const cell = CHUNK_SIZE / segs;
  const side = segs + 1;
  const pos = new Float32Array(side * side * 3);
  const nor = new Float32Array(side * side * 3);
  const col = new Float32Array(side * side * 3);
  const uv = new Float32Array(side * side * 2);
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      const src = i * step * m + j * step;
      const k = i * side + j;
      pos[k * 3] = g.ox + j * cell;
      pos[k * 3 + 1] = g.h[src];
      pos[k * 3 + 2] = g.oz + i * cell;
      nor[k * 3] = g.nx[src];
      nor[k * 3 + 1] = g.ny[src];
      nor[k * 3 + 2] = g.nz[src];
      col[k * 3] = g.col[src * 3];
      col[k * 3 + 1] = g.col[src * 3 + 1];
      col[k * 3 + 2] = g.col[src * 3 + 2];
      uv[k * 2] = (g.ox + j * cell) / 14;
      uv[k * 2 + 1] = (g.oz + i * cell) / 14;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * side + j;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Heights for the Rapier heightfield (COLLIDER_SEGS resolution).
 * Rapier stores heights in column-major order: heights[col * nrows + row].
 */
export function colliderHeights(g: TerrainGrid): Float32Array {
  const step = g.n / COLLIDER_SEGS;
  const side = COLLIDER_SEGS + 1;
  const m = g.n + 1;
  const out = new Float32Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const hv = g.h[row * step * m + col * step]; out[col * side + row] = Number.isFinite(hv) ? hv : 0;
    }
  }
  return out;
}
