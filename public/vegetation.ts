// Instanced vegetation: forest trees, countryside trees, mountain pines and animated grass.
// Wind sway is applied in the vertex shader so no per-frame CPU work is needed.
import * as THREE from 'three';
import { CHUNK_SIZE } from './constants';
import { hash2, smoothstep } from './noise';
import { heightAt } from './terrain';
import { cityWeight, mountainWeight, regionWeights } from './terrainBase';
import type { RoadNetwork } from './roadNetwork';
import type { BoxCollider } from './roadMesh';

export const windUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

function swayMaterial(base: THREE.MeshStandardMaterial, amp: number): THREE.MeshStandardMaterial {
  base.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uWind;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ipos = instanceMatrix[3].xyz;
        #else
          vec3 ipos = vec3(0.0);
        #endif
        float hgt = max(position.y + 0.5, 0.0);
        float gust = sin(uTime * 1.3 + ipos.x * 0.07 + ipos.z * 0.05) + 0.5 * sin(uTime * 2.7 + ipos.z * 0.2);
        transformed.x += gust * hgt * ${amp.toFixed(4)} * uWind;
        transformed.z += cos(uTime * 1.1 + ipos.x * 0.05) * hgt * ${(amp * 0.6).toFixed(4)} * uWind;`,
      );
  };
  base.customProgramCacheKey = () => `sway-${amp}`;
  return base;
}

let mats: {
  trunk: THREE.MeshStandardMaterial;
  pine: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
} | null = null;

function getVegMaterials() {
  if (mats) return mats;
  mats = {
    trunk: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 }),
    pine: swayMaterial(new THREE.MeshStandardMaterial({ color: 0x1d4224, roughness: 0.85, flatShading: false }), 0.012),
    leaf: swayMaterial(new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.8 }), 0.010),
    grass: swayMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }), 0.05),
  };
  return mats;
}

export interface VegOptions {
  treeDensity: number; // 0..1
  grass: boolean;
  grassDensity: number;
}

export interface VegChunkResult {
  group: THREE.Group;
  colliders: BoxCollider[];
}

const TREE_CELL = 14;

export function buildVegetationChunk(ix: number, iz: number, net: RoadNetwork, opt: VegOptions): VegChunkResult {
  const M = getVegMaterials();
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const x0 = ix * CHUNK_SIZE;
  const z0 = iz * CHUNK_SIZE;
  const pines: THREE.Matrix4[] = [];
  const broad: THREE.Matrix4[] = [];
  const trunks: { m: THREE.Matrix4; h: number }[] = [];
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();

  const cells = Math.floor(CHUNK_SIZE / TREE_CELL);
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const cx = x0 + (j + 0.5) * TREE_CELL + (hash2(i * 3.3 + ix, j * 1.1 + iz) - 0.5) * TREE_CELL * 0.8;
      const cz = z0 + (i + 0.5) * TREE_CELL + (hash2(j * 2.2 + iz, i * 4.4 + ix) - 0.5) * TREE_CELL * 0.8;
      const r = hash2(cx * 0.37 + 1.3, cz * 0.41 - 2.2);
      const w = regionWeights(cx, cz);
      if (w.city > 0.1 || w.coast < 0.9) continue;
      const mount = mountainWeight(cx, cz);
      let density = w.forest * 0.78 + w.countryside * 0.1 + mount * 0.25;
      density *= opt.treeDensity;
      if (r > density) continue;
      const h = heightAt(cx, cz);
      if (h < 1.0) continue;
      const slope = 0;
      void slope;
      const near = net.nearest(cx, cz, 14);
      if (near && near.d < near.sample.hw + 4.5) continue;
      if (cityWeight(cx, cz) > 0.02) continue;
      const scale = 0.8 + hash2(cx * 2.1, cz * 1.9) * 0.7;
      const isPine = mount > 0.2 || hash2(cz * 5.5, cx * 0.9) < 0.55 + mount * 0.4;
      const yaw = hash2(cx * 7.7, cz * 3.9) * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      p.set(cx, h, cz);
      s.set(scale, scale, scale);
      const m = new THREE.Matrix4().compose(p, q, s);
      if (isPine) pines.push(m);
      else broad.push(m);
      trunks.push({ m, h: (isPine ? 6.5 : 4.2) * scale });
      colliders.push({ x: cx, y: h + 2, z: cz, hx: 0.45 * scale, hy: 2.2, hz: 0.45 * scale, yaw: 0 });
    }
  }

  // Trunks (shared geometry per type)
  if (trunks.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 1, 6);
    trunkGeo.translate(0, 0.5, 0);
    const tm = new THREE.InstancedMesh(trunkGeo, M.trunk, trunks.length);
    const tmp = new THREE.Matrix4();
    trunks.forEach((t, i) => {
      tmp.copy(t.m);
      const sc = new THREE.Matrix4().makeScale(1, t.h * 0.7, 1);
      tmp.multiply(sc);
      tm.setMatrixAt(i, tmp);
    });
    tm.instanceMatrix.needsUpdate = true;
    tm.castShadow = true;
    group.add(tm);
  }

  if (pines.length) {
    const cone = new THREE.ConeGeometry(2.2, 7.0, 7, 3);
    cone.translate(0, 6.2, 0);
    const cone2 = new THREE.ConeGeometry(1.5, 5.0, 7, 2);
    cone2.translate(0, 9.0, 0);
    const merged = mergeGeos([cone, cone2]);
    const im = new THREE.InstancedMesh(merged, M.pine, pines.length);
    pines.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    group.add(im);
  }
  if (broad.length) {
    const sph = new THREE.IcosahedronGeometry(3.2, 1);
    sph.translate(0, 6.0, 0);
    const im = new THREE.InstancedMesh(sph, M.leaf, broad.length);
    broad.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    group.add(im);
  }

  // Grass blades near the player (only built for chunks close to the camera)
  if (opt.grass && opt.grassDensity > 0) {
    const blades: THREE.Matrix4[] = [];
    const colors: number[] = [];
    const count = Math.floor(2400 * opt.grassDensity);
    for (let k = 0; k < count; k++) {
      const gx = x0 + hash2(k * 1.17 + ix * 9.1, iz * 3.7 + 0.3) * CHUNK_SIZE;
      const gz = z0 + hash2(k * 2.31 + iz * 4.9, ix * 1.3 + 0.7) * CHUNK_SIZE;
      const w = regionWeights(gx, gz);
      const gdens = w.countryside * 0.9 + w.forest * 0.7 + w.mountain * 0.3 + w.city * 0.2;
      if (hash2(gx * 0.91, gz * 1.07) > gdens) continue;
      const h = heightAt(gx, gz);
      if (h < 0.8 || w.coast < 0.9) continue;
      const near = net.nearest(gx, gz, 6);
      if (near && near.d < near.sample.hw + 1) continue;
      const sc = 0.8 + hash2(gx, gz) * 0.8;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash2(gz, gx) * Math.PI);
      blades.push(new THREE.Matrix4().compose(new THREE.Vector3(gx, h, gz), q, new THREE.Vector3(sc, sc, sc)));
      const tint = hash2(gx * 3.3, gz * 2.2);
      colors.push(0.12 + tint * 0.1, 0.22 + tint * 0.14, 0.05 + tint * 0.03);
    }
    if (blades.length) {
      const geo = new THREE.BufferGeometry();
      const bladeVerts = new Float32Array([-0.12, 0, 0, 0.12, 0, 0, 0.0, 0.8, 0, -0.1, 0, 0.0, 0.1, 0, 0.0, 0.0, 0.7, 0.0]);
      geo.setAttribute('position', new THREE.BufferAttribute(bladeVerts, 3));
      const vc = new Float32Array([0.1, 0.18, 0.05, 0.1, 0.18, 0.05, 0.35, 0.55, 0.12, 0.1, 0.18, 0.05, 0.1, 0.18, 0.05, 0.3, 0.5, 0.1]);
      geo.setAttribute('color', new THREE.BufferAttribute(vc, 3));
      geo.setIndex([0, 1, 2, 3, 4, 5]);
      const im = new THREE.InstancedMesh(geo, M.grass, blades.length);
      blades.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    }
  }
  return { group, colliders };
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let pos: number[] = [];
  let nor: number[] = [];
  let idx: number[] = [];
  let off = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < p.count; i++) idx.push(off + i);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  pos = [];
  nor = [];
  idx = [];
  return out;
}

export { smoothstep };
