// Road network: splines through the world graph, sampled every few metres.
// Provides spatial queries (for terrain flattening, placement and driving), bridge /
// tunnel metadata, and Dijkstra routing for GPS.
import { smoothstep } from './noise';
import { baseHeight } from './terrainBase';
import { EDGES, NODES, RIVERS, ROAD_WIDTH, type RoadType } from './worldData';

export const SAMPLE_STEP = 4;
const CELL = 64;

export interface RoadSample {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent (XZ)
  tz: number;
  hw: number; // half road width
  edge: number;
  idx: number; // index within edge
  dist: number; // distance along edge (m)
  bridge: boolean;
  tunnel: boolean;
  cover: number; // tunnel roof blend 0..1
  type: RoadType;
}

export interface RoadEdge {
  id: number;
  a: string;
  b: string;
  type: RoadType;
  width: number;
  length: number;
  tunnel: boolean;
  samples: RoadSample[];
}

export interface NetNode {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: string;
  petrol: boolean;
  adj: { edge: number; reverse: boolean; to: string }[];
  signalized: boolean;
}

export interface NearestRoad {
  sample: RoadSample;
  d: number;
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
}

const riverSegs: Seg[] = [];
for (const r of RIVERS) {
  for (let i = 0; i < r.pts.length - 1; i++) {
    riverSegs.push({
      ax: r.pts[i][0],
      az: r.pts[i][1],
      bx: r.pts[i + 1][0],
      bz: r.pts[i + 1][1],
      w: r.width,
    });
  }
}

/** Distance to nearest river centreline and its width. */
export function riverInfo(x: number, z: number): { d: number; w: number } {
  let best = 1e9;
  let bw = 12;
  for (const s of riverSegs) {
    const vx = s.bx - s.ax;
    const vz = s.bz - s.az;
    const l2 = vx * vx + vz * vz;
    let t = ((x - s.ax) * vx + (z - s.az) * vz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = s.ax + vx * t - x;
    const pz = s.az + vz * t - z;
    const d = Math.sqrt(px * px + pz * pz);
    if (d < best) {
      best = d;
      bw = s.w;
    }
  }
  return { d: best, w: bw };
}

class GridIndex {
  private cells = new Map<number, RoadSample[]>();
  add(s: RoadSample): void {
    const k = cellKey(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
    let arr = this.cells.get(k);
    if (!arr) {
      arr = [];
      this.cells.set(k, arr);
    }
    arr.push(s);
  }
  query(x: number, z: number, r: number, out: RoadSample[]): void {
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL);
    const z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const arr = this.cells.get(cellKey(cx, cz));
        if (arr) for (const s of arr) out.push(s);
      }
    }
  }
}

function cellKey(cx: number, cz: number): number {
  return (cx + 100000) * 200003 + (cz + 100000);
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class RoadNetwork {
  edges: RoadEdge[] = [];
  nodes = new Map<string, NetNode>();
  samples: RoadSample[] = [];
  private index = new GridIndex();
  private scratch: RoadSample[] = [];

  constructor() {
    for (const n of NODES) {
      this.nodes.set(n.id, {
        id: n.id,
        name: n.name,
        x: n.x,
        z: n.z,
        kind: n.kind,
        petrol: !!n.petrol,
        adj: [],
        signalized: false,
      });
    }
    EDGES.forEach((e, id) => {
      const a = this.nodes.get(e.a);
      const b = this.nodes.get(e.b);
      if (!a || !b) throw new Error(`Bad edge ${e.a}-${e.b}`);
      const ctrl: [number, number][] = [[a.x, a.z], ...(e.via ?? []), [b.x, b.z]];
      const pts = this.spline(ctrl);
      const width = ROAD_WIDTH[e.type];
      const hw = width * 0.5;
      const samples: RoadSample[] = [];
      let dist = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (i > 0) dist += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
        const q0 = pts[Math.max(0, i - 1)];
        const q1 = pts[Math.min(pts.length - 1, i + 1)];
        const tl = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) || 1;
        const raw = baseHeight(p[0], p[1]);
        const ri = riverInfo(p[0], p[1]);
        const bridge = ri.d < ri.w * 0.5 + 3 || raw < 0.8;
        samples.push({
          x: p[0],
          y: 0,
          z: p[1],
          tx: (q1[0] - q0[0]) / tl,
          tz: (q1[1] - q0[1]) / tl,
          hw,
          edge: id,
          idx: i,
          dist,
          bridge,
          tunnel: false,
          cover: 0,
          type: e.type,
        });
      }
      // Tunnel coverage (ramped at both ends)
      const len = dist;
      for (const s of samples) {
        if (e.tunnel) {
          const edgeDist = Math.min(s.dist, len - s.dist);
          s.tunnel = edgeDist > 8;
          s.cover = smoothstep(4, 26, edgeDist);
        }
      }
      // Height: smoothed base terrain; bridges forced above water.
      const raw = samples.map((s) => (s.bridge ? 5.5 : Math.max(baseHeight(s.x, s.z), 0.6)));
      const sm = this.smooth(this.smooth(raw, 12), 6);
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        s.y = s.bridge ? Math.max(sm[i], 5.0) : sm[i];
      }
      const edge: RoadEdge = { id, a: e.a, b: e.b, type: e.type, width, length: len, tunnel: !!e.tunnel, samples };
      this.edges.push(edge);
      a.adj.push({ edge: id, reverse: false, to: e.b });
      b.adj.push({ edge: id, reverse: true, to: e.a });
      for (const s of samples) {
        this.samples.push(s);
        this.index.add(s);
      }
    });
    for (const n of this.nodes.values()) {
      n.signalized = n.adj.length >= 3 && n.kind === 'junction';
    }
  }

  private spline(ctrl: [number, number][]): [number, number][] {
    const P = [...ctrl];
    const first: [number, number] = [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]];
    const n = P.length;
    const last: [number, number] = [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]];
    const Q = [first, ...P, last];
    const out: [number, number][] = [];
    for (let i = 1; i < Q.length - 2; i++) {
      const p0 = Q[i - 1];
      const p1 = Q[i];
      const p2 = Q[i + 1];
      const p3 = Q[i + 2];
      const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(2, Math.ceil(L / SAMPLE_STEP));
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        out.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    const end = P[n - 1];
    out.push([end[0], end[1]]);
    return out;
  }

  private smooth(arr: number[], r: number): number[] {
    const out = new Array<number>(arr.length);
    for (let i = 0; i < arr.length; i++) {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, i - r); j <= Math.min(arr.length - 1, i + r); j++) {
        s += arr[j];
        c++;
      }
      out[i] = s / c;
    }
    return out;
  }

  /** Nearest road sample to a point within maxR metres (or null). */
  nearest(x: number, z: number, maxR: number): NearestRoad | null {
    this.scratch.length = 0;
    this.index.query(x, z, maxR, this.scratch);
    let best: RoadSample | null = null;
    let bd = maxR * maxR;
    for (const s of this.scratch) {
      const dx = s.x - x;
      const dz = s.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        best = s;
      }
    }
    return best ? { sample: best, d: Math.sqrt(bd) } : null;
  }

  /** Find the road point closest to the position, with heading. */
  nearestNode(x: number, z: number): NetNode {
    let best: NetNode | null = null;
    let bd = Infinity;
    for (const n of this.nodes.values()) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best!;
  }

  /** Shortest route between two nodes, returned as a dense XZ polyline. */
  route(fromId: string, toId: string): { x: number; z: number; y: number }[] | null {
    const dist = new Map<string, number>();
    const prev = new Map<string, { node: string; edge: number; reverse: boolean }>();
    const open = new Set<string>();
    for (const id of this.nodes.keys()) dist.set(id, Infinity);
    dist.set(fromId, 0);
    open.add(fromId);
    while (open.size > 0) {
      let cur = '';
      let cd = Infinity;
      for (const id of open) {
        const d = dist.get(id)!;
        if (d < cd) {
          cd = d;
          cur = id;
        }
      }
      open.delete(cur);
      if (cur === toId) break;
      const node = this.nodes.get(cur)!;
      for (const a of node.adj) {
        const e = this.edges[a.edge];
        const nd = cd + e.length;
        if (nd < dist.get(a.to)!) {
          dist.set(a.to, nd);
          prev.set(a.to, { node: cur, edge: a.edge, reverse: a.reverse });
          open.add(a.to);
        }
      }
    }
    if (!isFinite(dist.get(toId)!)) return null;
    const legs: { edge: number; reverse: boolean }[] = [];
    let cur = toId;
    while (cur !== fromId) {
      const p = prev.get(cur);
      if (!p) return null;
      legs.push({ edge: p.edge, reverse: p.reverse });
      cur = p.node;
    }
    legs.reverse();
    const out: { x: number; z: number; y: number }[] = [];
    for (const leg of legs) {
      const e = this.edges[leg.edge];
      const arr = leg.reverse ? [...e.samples].reverse() : e.samples;
      for (const s of arr) out.push({ x: s.x, z: s.z, y: s.y });
    }
    return out;
  }

  /** Route length in metres for a polyline. */
  static length(pts: { x: number; z: number }[]): number {
    let l = 0;
    for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    return l;
  }
}

/** The one road network shared by terrain, placement, traffic and UI. */
let singleton: RoadNetwork | null = null;
export function getRoadNetwork(): RoadNetwork {
  if (!singleton) singleton = new RoadNetwork();
  return singleton;
}
