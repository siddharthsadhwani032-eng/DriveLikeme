// Small helper for building merged BufferGeometry from quads and boxes.
import * as THREE from 'three';

export class GeoBatch {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  private col: number[] | null = null;

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** Adds a quad given four corners in order (counter-clockwise seen from `normal`). */
  quad(
    a: number[],
    b: number[],
    c: number[],
    d: number[],
    n: number[],
    uv: [number, number, number, number, number, number, number, number] = [0, 0, 1, 0, 1, 1, 0, 1],
  ): void {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 4; i++) this.nor.push(n[0], n[1], n[2]);
    this.uv.push(uv[0], uv[1], uv[2], uv[3], uv[4], uv[5], uv[6], uv[7]);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Axis-aligned box rotated by yaw around Y. Visible faces only (sides + top + bottom). */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number): void {
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const P = (lx: number, ly: number, lz: number): number[] => [
      cx + lx * cs + lz * sn,
      cy + ly,
      cz - lx * sn + lz * cs,
    ];
    const N = (lx: number, ly: number, lz: number): number[] => [lx * cs + lz * sn, ly, -lx * sn + lz * cs];
    const faces: [number[][], number[]][] = [
      [[P(hx, -hy, -hz), P(hx, -hy, hz), P(hx, hy, hz), P(hx, hy, -hz)], N(1, 0, 0)],
      [[P(-hx, -hy, hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(-hx, hy, hz)], N(-1, 0, 0)],
      [[P(-hx, hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), P(-hx, hy, hz)], N(0, 1, 0)],
      [[P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, -hy, -hz), P(-hx, -hy, -hz)], N(0, -1, 0)],
      [[P(hx, -hy, hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(hx, hy, hz)], N(0, 0, 1)],
      [[P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz)], N(0, 0, -1)],
    ];
    for (const [q, n] of faces) this.quad(q[0], q[1], q[2], q[3], n);
  }

  /** Overrides vertex colours for subsequently added vertices (optional). */
  setColorForNext(): void {
    if (!this.col) this.col = [];
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
