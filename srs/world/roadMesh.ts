// Builds road surface, lane markings, bridges, tunnels and their collider boxes per chunk.
// Each road segment belongs to exactly one chunk (by midpoint), so chunks tile seamlessly.
import * as THREE from 'three';
import { GeoBatch } from '../assets/geoBatch';
import { chunkKey } from './noise';
import { CHUNK_SIZE } from './constants';
import { heightAt, TUNNEL_ROOF } from './terrain';
import type { RoadNetwork, RoadSample } from './roadNetwork';

export interface BoxCollider {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

export interface RoadChunkMeshes {
  road: THREE.BufferGeometry | null;
  marking: THREE.BufferGeometry | null;
  tunnel: THREE.BufferGeometry | null;
  concrete: THREE.BufferGeometry | null;
  colliders: BoxCollider[];
}

type Seg = [RoadSample, RoadSample];

export class RoadSegmentIndex {
  private map = new Map<number, Seg[]>();

  constructor(net: RoadNetwork) {
    for (const e of net.edges) {
      for (let i = 0; i < e.samples.length - 1; i++) {
        const a = e.samples[i];
        const b = e.samples[i + 1];
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const k = chunkKey(Math.floor(mx / CHUNK_SIZE), Math.floor(mz / CHUNK_SIZE));
        let arr = this.map.get(k);
        if (!arr) {
          arr = [];
          this.map.set(k, arr);
        }
        arr.push([a, b]);
      }
    }
  }

  get(ix: number, iz: number): Seg[] {
    return this.map.get(chunkKey(ix, iz)) ?? [];
  }
}

const UP = [0, 1, 0];
const DOWN = [0, -1, 0];
const SURFACE_LIFT = 0.12;

export function buildRoadChunk(segs: Seg[]): RoadChunkMeshes {
  const road = new GeoBatch();
  const marking = new GeoBatch();
  const tunnel = new GeoBatch();
  const concrete = new GeoBatch();
  const colliders: BoxCollider[] = [];

  for (const [a, b] of segs) {
    const la = [-a.tz, 0, a.tx];
    const lb = [-b.tz, 0, b.tx];
    const ay = a.y + SURFACE_LIFT;
    const by = b.y + SURFACE_LIFT;
    const L = (s: RoadSample, l: number[], k: number, y: number) => [s.x + l[0] * k, y, s.z + l[2] * k];

    // Road surface (u across width, v along distance)
    const va = a.dist / 9;
    const vb = b.dist / 9;
    road.quad(
      L(a, la, a.hw, ay),
      L(b, lb, b.hw, by),
      L(b, lb, -b.hw, by),
      L(a, la, -a.hw, ay),
      UP,
      [0, va, 0, vb, 1, vb, 1, va],
    );

    // Dashed centre line
    if (Math.floor(a.dist / 3.5) % 2 === 0) {
      const w = 0.12;
      marking.quad(
        L(a, la, w, ay + 0.03),
        L(b, lb, w, by + 0.03),
        L(b, lb, -w, by + 0.03),
        L(a, la, -w, ay + 0.03),
        UP,
      );
    }
    // Continuous edge lines
    for (const side of [1, -1]) {
      const k = side * (a.hw - 0.4);
      const kb = side * (b.hw - 0.4);
      const w = 0.16;
      marking.quad(
        L(a, la, k + w, ay + 0.03),
        L(b, lb, kb + w, by + 0.03),
        L(b, lb, kb - w, by + 0.03),
        L(a, la, k - w, ay + 0.03),
        UP,
      );
    }

    // Tunnels: concrete walls + roof slab inside the terrain cover
    if (a.tunnel && b.tunnel) {
      const roofY = a.y + TUNNEL_ROOF - 0.15;
      const roofYb = b.y + TUNNEL_ROOF - 0.15;
      const wallW = 0.55;
      for (const side of [1, -1]) {
        const ka = side * (a.hw + wallW);
        const kb = side * (b.hw + wallW);
        const n = [side * la[0], 0, side * la[2]];
        tunnel.quad(
          L(a, la, ka, ay),
          L(b, lb, kb, by),
          L(b, lb, kb, roofYb),
          L(a, la, ka, roofY),
          [-n[0], 0, -n[2]],
        );
        const midx = (a.x + b.x) / 2;
        const midz = (a.z + b.z) / 2;
        const midy = (a.y + b.y) / 2;
        const yaw = Math.atan2(a.tx, a.tz);
        const len = Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.2;
        colliders.push({
          x: midx + la[0] * ka,
          y: midy + TUNNEL_ROOF * 0.5,
          z: midz + la[2] * ka,
          hx: 0.35,
          hy: TUNNEL_ROOF * 0.5,
          hz: len,
          yaw,
        });
      }
      tunnel.quad(
        L(a, la, -(a.hw + wallW), roofY),
        L(b, lb, -(b.hw + wallW), roofYb),
        L(b, lb, b.hw + wallW, roofYb),
        L(a, la, a.hw + wallW, roofY),
        DOWN,
      );
    }

    // Bridges: railings, deck colliders, and piers down to the terrain
    if (a.bridge && b.bridge) {
      for (const side of [1, -1]) {
        const ka = side * (a.hw + 0.25);
        const kb = side * (b.hw + 0.25);
        const n = [side * la[0], 0, side * la[2]];
        concrete.quad(L(a, la, ka, ay), L(b, lb, kb, by), L(b, lb, kb, by + 0.9), L(a, la, ka, ay + 0.9), [n[0], 0, n[2]]);
      }
      const yaw = Math.atan2(a.tx, a.tz);
      const len = Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.25;
      colliders.push({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2 + SURFACE_LIFT - 0.5,
        z: (a.z + b.z) / 2,
        hx: a.hw + 0.4,
        hy: 0.5,
        hz: len,
        yaw,
      });
    }
    if (a.bridge && a.idx % 6 === 0) {
      const ground = heightAt(a.x, a.z);
      if (ground < a.y - 2.5) {
        const top = a.y;
        const bottom = Math.max(ground - 2, -28);
        concrete.box(a.x, (top + bottom) / 2, a.z, a.hw * 0.7, (top - bottom) / 2, 1.0, Math.atan2(a.tx, a.tz));
      }
    }
  }

  return {
    road: road.empty ? null : road.toGeometry(),
    marking: marking.empty ? null : marking.toGeometry(),
    tunnel: tunnel.empty ? null : tunnel.toGeometry(),
    concrete: concrete.empty ? null : concrete.toGeometry(),
    colliders,
  };
}
