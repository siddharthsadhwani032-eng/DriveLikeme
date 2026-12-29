// City, village, street furniture, traffic signals and petrol station generation.
// All placement is global-deterministic (hash-based on fixed lot grids) and then filtered
// to the chunk being built, so neighbouring chunks never disagree.
import * as THREE from 'three';
import { getMaterials } from '../assets/materials';
import { CHUNK_SIZE } from './constants';
import { hash2, smoothstep } from './noise';
import { heightAt } from './terrain';
import { cityWeight, regionWeights } from './terrainBase';
import type { RoadNetwork, RoadSample } from './roadNetwork';
import type { BoxCollider } from './roadMesh';
import { NODES, VILLAGE_IDS, nodeById } from './worldData';

export const facadeUniforms = { uNight: { value: 0 } };
let facadeMat: THREE.MeshStandardMaterial | null = null;

/** Facade material: procedural window grid computed in world space, lit at night. */
export function getFacadeMaterial(): THREE.MeshStandardMaterial {
  if (facadeMat) return facadeMat;
  facadeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.05 });
  facadeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = facadeUniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wpIn = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpIn = instanceMatrix * wpIn;
          vWN = mat3(instanceMatrix) * normal;
        #else
          vWN = normal;
        #endif
        vWPos = (modelMatrix * wpIn).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;\nuniform float uNight;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 nW = normalize(vWN);
        vec2 fuv = abs(nW.y) > 0.5 ? vWPos.xz : (abs(nW.x) > 0.5 ? vec2(vWPos.z, vWPos.y) : vec2(vWPos.x, vWPos.y));
        vec2 cellSz = vec2(3.6, 3.3);
        vec2 gC = fuv / cellSz;
        vec2 cid = floor(gC);
        vec2 fC = fract(gC);
        float winMask = step(0.22, fC.x) * step(fC.x, 0.78) * step(0.3, fC.y) * step(fC.y, 0.82);
        float rnd = fract(sin(dot(cid, vec2(12.9898, 78.233))) * 43758.5453);
        float ledge = step(0.0, vWPos.y) * step(fC.y, 0.12) * 0.0;
        vec3 glassTint = vec3(0.10, 0.14, 0.18);
        diffuseColor.rgb = mix(diffuseColor.rgb, glassTint * (0.7 + 0.6 * rnd), winMask * 0.85);
        diffuseColor.rgb *= 1.0 - ledge;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float litW = step(0.55, rnd);
        float curtain = step(0.5, fract(sin(dot(cid, vec2(3.1, 91.7))) * 1357.0));
        totalEmissiveRadiance += vec3(1.0, 0.82, 0.52) * winMask * litW * uNight * (0.9 + 0.5 * curtain) * 1.4;`,
      );
  };
  facadeMat.customProgramCacheKey = () => 'facade-v1';
  return facadeMat;
}

// ---------------------------------------------------------------------------
// Traffic signals (phase logic shared by AI traffic and visuals)
export type Axis = 'ns' | 'ew';
export type LightState = 'red' | 'amber' | 'green';

export function signalAxisState(nodeId: string, axis: Axis, time: number): LightState {
  const off = hash2(nodeId.length * 3.1, nodeId.charCodeAt(1) * 1.7) * 24;
  const t = (time + off) % 24;
  if (axis === 'ns') {
    if (t < 10) return 'green';
    if (t < 12) return 'amber';
    return 'red';
  }
  if (t >= 12 && t < 22) return 'green';
  if (t >= 22 && t < 24) return 'amber';
  return 'red';
}

interface SignalEntry {
  nodeId: string;
  mesh: THREE.InstancedMesh;
  base: number; // first instance index (3 lamps per head)
  heads: Axis[];
}

class SignalRegistry {
  entries: SignalEntry[] = [];
  update(time: number): void {
    const bright = new THREE.Color();
    const dim = new THREE.Color(0.05, 0.05, 0.05);
    const red = new THREE.Color(9, 0.2, 0.15);
    const amber = new THREE.Color(9, 4.5, 0.2);
    const green = new THREE.Color(0.3, 9, 0.5);
    for (const e of this.entries) {
      for (let h = 0; h < e.heads.length; h++) {
        const st = signalAxisState(e.nodeId, e.heads[h], time);
        for (let k = 0; k < 3; k++) {
          const idx = e.base + h * 3 + k;
          const lampState: LightState = k === 0 ? 'red' : k === 1 ? 'amber' : 'green';
          bright.copy(st === lampState ? (k === 0 ? red : k === 1 ? amber : green) : dim);
          e.mesh.setColorAt(idx, bright);
        }
      }
      if (e.mesh.instanceColor) e.mesh.instanceColor.needsUpdate = true;
    }
  }
  removeChunk(group: THREE.Object3D): void {
    this.entries = this.entries.filter((e) => !isDescendant(e.mesh, group));
  }
  add(e: SignalEntry): void {
    this.entries.push(e);
  }
}

function isDescendant(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let o: THREE.Object3D | null = obj;
  while (o) {
    if (o === ancestor) return true;
    o = o.parent;
  }
  return false;
}

export const signalRegistry = new SignalRegistry();

// ---------------------------------------------------------------------------
// Petrol stations (global list used by gameplay refuelling and the map)
export interface PetrolStation {
  x: number;
  z: number;
  yaw: number;
  pumps: { x: number; z: number }[];
  name: string;
}

let petrolCache: PetrolStation[] | null = null;
export function getPetrolStations(): PetrolStation[] {
  if (petrolCache) return petrolCache;
  petrolCache = [];
  for (const n of NODES) {
    if (!n.petrol) continue;
    const yaw = 0;
    const cx = n.x + 24;
    const cz = n.z + 18;
    const pumps = [-4, 4].flatMap((dx) => [-3, 3].map((dz) => ({ x: cx + dx, z: cz + dz * 1 })));
    petrolCache.push({ x: cx, z: cz, yaw, pumps, name: `${nodeById(n.id)?.name ?? 'Petrol'} Fuel` });
  }
  return petrolCache;
}

// ---------------------------------------------------------------------------
// Chunk builder
export interface CityChunkResult {
  group: THREE.Group;
  colliders: BoxCollider[];
  signalEntries: number;
}

const LOT = 36;
const ROAD_BUFFER = 9;

interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
  kind: 'tower' | 'house' | 'shop';
  color: THREE.Color;
}

const TOWER_COLORS = ['#d9d4c7', '#b8c2cc', '#8d9aa6', '#e6e1d6', '#7d8b99', '#c9b59b', '#a0a9b3'];
const HOUSE_COLORS = ['#f0e6d2', '#e8d9bf', '#d9c3a0', '#bcd0d6', '#f4f0e8', '#d7b9a0', '#c7d6b2'];

function inChunk(x: number, z: number, ix: number, iz: number): boolean {
  return Math.floor(x / CHUNK_SIZE) === ix && Math.floor(z / CHUNK_SIZE) === iz;
}

export function buildCityChunk(ix: number, iz: number, net: RoadNetwork): CityChunkResult {
  const mats = getMaterials();
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const boxes: Box[] = [];
  const parkingQuads: { x: number; z: number; w: number; d: number; yaw: number; y: number }[] = [];
  const x0 = ix * CHUNK_SIZE;
  const z0 = iz * CHUNK_SIZE;
  const x1 = x0 + CHUNK_SIZE;
  const z1 = z0 + CHUNK_SIZE;

  // ---- Lots (downtown towers, residential blocks, houses, parking)
  const lx0 = Math.floor((x0 - 60) / LOT);
  const lx1 = Math.floor((x1 + 60) / LOT);
  const lz0 = Math.floor((z0 - 60) / LOT);
  const lz1 = Math.floor((z1 + 60) / LOT);
  for (let gx = lx0; gx <= lx1; gx++) {
    for (let gz = lz0; gz <= lz1; gz++) {
      const cxw = gx * LOT + LOT * 0.5;
      const czw = gz * LOT + LOT * 0.5;
      if (!inChunk(cxw, czw, ix, iz)) continue;
      const city = cityWeight(cxw, czw);
      const w = regionWeights(cxw, czw);
      if (city < 0.12 && w.countryside < 0.5) continue;
      const near = net.nearest(cxw, czw, 40);
      if (near && near.d < near.sample.hw + ROAD_BUFFER) continue;
      const r1 = hash2(gx * 1.73 + 0.5, gz * 2.31 + 0.5);
      const r2 = hash2(gx * 3.11 + 9.1, gz * 1.77 + 4.2);
      const r3 = hash2(gx * 5.7 + 1.1, gz * 0.37 + 7.9);
      const ground = heightAt(cxw, czw);
      if (ground < 1.2 || w.coast < 0.5) continue;
      const yaw = Math.floor(r3 * 4) * (Math.PI / 2);
      const dCenter = Math.sqrt(cxw * cxw + czw * czw);
      if (city > 0.45 && r1 < 0.92) {
        // Downtown towers
        const tall = (1 - smoothstep(0, 520, dCenter)) * 150 + 22;
        const h = tall * (0.45 + 0.55 * r2);
        const fw = 16 + r2 * 10;
        const fd = 16 + r1 * 10;
        boxes.push({ x: cxw, y: ground, z: czw, w: fw, h, d: fd, yaw, kind: 'tower', color: new THREE.Color(TOWER_COLORS[Math.floor(r1 * 997) % TOWER_COLORS.length]) });
      } else if (city > 0.12 && r1 < 0.85) {
        // Residential apartments
        const h = 10 + r2 * 22;
        boxes.push({ x: cxw, y: ground, z: czw, w: 18 + r3 * 8, h, d: 16 + r1 * 6, yaw, kind: 'house', color: new THREE.Color(HOUSE_COLORS[Math.floor(r2 * 997) % HOUSE_COLORS.length]) });
      } else if (r1 > 0.9 && city > 0.25) {
        parkingQuads.push({ x: cxw, z: czw, w: LOT * 0.8, d: LOT * 0.8, yaw, y: ground });
      } else if (w.countryside > 0.4 && r2 < 0.22) {
        boxes.push({ x: cxw, y: ground, z: czw, w: 8 + r3 * 4, h: 6 + r1 * 2, d: 9 + r2 * 3, yaw, kind: 'house', color: new THREE.Color(HOUSE_COLORS[Math.floor(r3 * 997) % HOUSE_COLORS.length]) });
      }
    }
  }

  // ---- Villages: houses + shop around village centres
  for (const id of VILLAGE_IDS) {
    const node = nodeById(id);
    if (!node) continue;
    const n = 9;
    for (let k = 0; k < n; k++) {
      const a = hash2(k * 3.7 + node.x * 0.01, node.z * 0.013) * Math.PI * 2;
      const rad = 22 + hash2(k * 1.3 + 2, node.x * 0.02 + 5) * 58;
      const px = node.x + Math.cos(a) * rad + 10;
      const pz = node.z + Math.sin(a) * rad + 12;
      if (!inChunk(px, pz, ix, iz)) continue;
      const near = net.nearest(px, pz, 22);
      if (near && near.d < near.sample.hw + 5) continue;
      const ground = heightAt(px, pz);
      if (ground < 1.5) continue;
      const r = hash2(k * 9.1 + 1, node.z * 0.07 + k);
      boxes.push({
        x: px,
        y: ground,
        z: pz,
        w: 8 + r * 4,
        h: 5.5 + r * 1.5,
        d: 9 + r * 3,
        yaw: Math.floor(r * 4) * (Math.PI / 2),
        kind: 'house',
        color: new THREE.Color(HOUSE_COLORS[k % HOUSE_COLORS.length]),
      });
    }
    if (inChunk(node.x - 14, node.z - 16, ix, iz)) {
      const g = heightAt(node.x - 14, node.z - 16);
      boxes.push({ x: node.x - 14, y: g, z: node.z - 16, w: 12, h: 5, d: 9, yaw: 0, kind: 'shop', color: new THREE.Color('#e9e0cc') });
      const shopSign = new THREE.Mesh(new THREE.BoxGeometry(6, 1, 0.2), new THREE.MeshStandardMaterial({ color: 0xc94b2b, emissive: 0x602010, emissiveIntensity: 0.6, roughness: 0.5 }));
      shopSign.position.set(node.x - 14, g + 5.8, node.z - 16 + 4.6);
      group.add(shopSign);
    }
  }

  // ---- Build instanced buildings
  const towers = boxes.filter((b) => b.kind === 'tower');
  const houses = boxes.filter((b) => b.kind !== 'tower');
  const facade = getFacadeMaterial();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const mkInst = (list: Box[], material: THREE.Material): THREE.InstancedMesh | null => {
    if (list.length === 0) return null;
    const im = new THREE.InstancedMesh(boxGeo, material, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    list.forEach((b, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw);
      m.compose(new THREE.Vector3(b.x, b.y + b.h / 2, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
      im.setMatrixAt(i, m);
      im.setColorAt(i, b.color);
      colliders.push({ x: b.x, y: b.y + b.h / 2, z: b.z, hx: b.w / 2, hy: b.h / 2, hz: b.d / 2, yaw: b.yaw });
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  };
  const tm = mkInst(towers, facade);
  if (tm) group.add(tm);
  const hm = mkInst(houses, facade);
  if (hm) group.add(hm);

  // Roofs for houses (pitched) — instanced
  if (houses.length) {
    const roofGeo = new THREE.ConeGeometry(0.72, 1, 4, 1);
    roofGeo.rotateY(Math.PI / 4);
    const rm = new THREE.InstancedMesh(roofGeo, mats.redRoof, houses.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    houses.forEach((b, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw);
      m.compose(new THREE.Vector3(b.x, b.y + b.h + 0.5, b.z), q, new THREE.Vector3(b.w * 1.02, 1.5, b.d * 1.02));
      rm.setMatrixAt(i, m);
    });
    rm.instanceMatrix.needsUpdate = true;
    rm.castShadow = true;
    group.add(rm);
  }

  // Parking lots: asphalt + white stripes
  for (const p of parkingQuads) {
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), mats.road);
    pm.rotation.x = -Math.PI / 2;
    pm.rotation.z = -p.yaw;
    pm.position.set(p.x, p.y + 0.09, p.z);
    pm.receiveShadow = true;
    group.add(pm);
    const stripes = new THREE.Group();
    for (let s = -4; s <= 4; s++) {
      const st = new THREE.Mesh(new THREE.PlaneGeometry(0.15, p.d * 0.7), mats.marking);
      st.rotation.x = -Math.PI / 2;
      st.position.set(s * 3, 0.02, 0);
      stripes.add(st);
    }
    stripes.position.set(p.x, p.y + 0.1, p.z);
    stripes.rotation.y = p.yaw;
    group.add(stripes);
  }

  // ---- Street lamps along city / highway / country roads
  const lampPoles: THREE.Matrix4[] = [];
  const lampHeads: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const segsInChunk = net.samples.length; // not used directly
  void segsInChunk;
  const samplesHere: RoadSample[] = [];
  for (const e of net.edges) {
    for (let i = 0; i < e.samples.length; i += 1) {
      const s = e.samples[i];
      if (Math.floor(s.x / CHUNK_SIZE) !== ix || Math.floor(s.z / CHUNK_SIZE) !== iz) continue;
      samplesHere.push(s);
    }
  }
  for (const s of samplesHere) {
    if (s.idx % 9 !== 0 || s.bridge || s.tunnel) continue;
    const cw = cityWeight(s.x, s.z);
    if (cw < 0.2 && s.type !== 'city' && s.type !== 'highway') continue;
    const side = s.idx % 18 === 0 ? 1 : -1;
    const ox = -s.tz * side * (s.hw + 1.6);
    const oz = s.tx * side * (s.hw + 1.6);
    const gy = heightAt(s.x + ox, s.z + oz);
    if (gy < 0.5) continue;
    const pos = new THREE.Vector3(s.x + ox, gy, s.z + oz);
    q.setFromAxisAngle(up, 0);
    lampPoles.push(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1)));
    const headPos = new THREE.Vector3(s.x + ox - s.tz * side * -1.2 * 0, gy + 8.0, s.z + oz);
    lampHeads.push(new THREE.Matrix4().compose(headPos, q, new THREE.Vector3(1, 1, 1)));
  }
  if (lampPoles.length) {
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 8, 6);
    poleGeo.translate(0, 4, 0);
    const pm = new THREE.InstancedMesh(poleGeo, mats.pole, lampPoles.length);
    lampPoles.forEach((m, i) => pm.setMatrixAt(i, m));
    pm.instanceMatrix.needsUpdate = true;
    group.add(pm);
    const headGeo = new THREE.BoxGeometry(0.8, 0.22, 0.45);
    const hm2 = new THREE.InstancedMesh(headGeo, mats.streetLamp, lampHeads.length);
    lampHeads.forEach((m, i) => hm2.setMatrixAt(i, m));
    hm2.instanceMatrix.needsUpdate = true;
    group.add(hm2);
  }

  // ---- Traffic signals at signalized junctions inside this chunk
  const signalHeads: THREE.Matrix4[] = [];
  const headAxes: Axis[] = [];
  const signalNodes: { id: string; x: number; z: number; hw: number }[] = [];
  for (const n of net.nodes.values()) {
    if (!n.signalized || !inChunk(n.x, n.z, ix, iz)) continue;
    signalNodes.push({ id: n.id, x: n.x, z: n.z, hw: 5 });
  }
  for (const sn of signalNodes) {
    const gy = heightAt(sn.x, sn.z);
    const corners: [number, number][] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ];
    const poleH = 6.0;
    for (const [sx, sz] of corners) {
      const px = sn.x + sx * (sn.hw + 1.5);
      const pz = sn.z + sz * (sn.hw + 1.5);
      const gyc = heightAt(px, pz);
      const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, poleH, 6), mats.pole);
      pm.position.set(px, gyc + poleH / 2, pz);
      group.add(pm);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), mats.pole);
      arm.position.set(px - sx * 0.7, gyc + poleH - 0.3, pz);
      group.add(arm);
      void gy;
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(px - sx * 1.2, gyc + poleH - 0.3 - k * 0.3, pz),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1),
        );
        signalHeads.push(m);
      }
      headAxes.push(sx * sz > 0 ? 'ns' : 'ew');
    }
  }
  if (signalHeads.length) {
    const lampGeo = new THREE.SphereGeometry(0.2, 10, 8);
    const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), signalHeads.length);
    signalHeads.forEach((m, i) => lamps.setMatrixAt(i, m));
    lamps.instanceMatrix.needsUpdate = true;
    lamps.setColorAt(0, new THREE.Color(0.05, 0.05, 0.05));
    for (let i = 0; i < signalHeads.length; i++) lamps.setColorAt(i, new THREE.Color(0.05, 0.05, 0.05));
    group.add(lamps);
    // Each signal node owns 4 heads x 3 lamps = 12 consecutive instances.
    signalNodes.forEach((sn, k) => {
      signalRegistry.add({ nodeId: sn.id, mesh: lamps, base: k * 12, heads: headAxes.slice(k * 4, k * 4 + 4) });
    });
  }

  // ---- Petrol stations
  for (const st of getPetrolStations()) {
    if (!inChunk(st.x, st.z, ix, iz)) continue;
    const gy = heightAt(st.x, st.z);
    const sg = new THREE.Group();
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 12), mats.stationCanopy);
    canopy.position.set(0, 5.6, 0);
    sg.add(canopy);
    for (const [dx, dz] of [[-7, -5], [7, -5], [-7, 5], [7, 5]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 5.4, 8), mats.white);
      p.position.set(dx, 2.7, dz);
      sg.add(p);
    }
    const kiosk = new THREE.Mesh(new THREE.BoxGeometry(9, 4, 6), mats.station);
    kiosk.position.set(-14, 2, 0);
    sg.add(kiosk);
    for (const p of st.pumps) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 0.5), new THREE.MeshStandardMaterial({ color: 0x1c5bd1, roughness: 0.4 }));
      pump.position.set(p.x - st.x, 0.8, p.z - st.z);
      sg.add(pump);
    }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 0.2), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe066, emissiveIntensity: 0.6 }));
    sign.position.set(9, 6, 7);
    sg.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 7, 6), mats.pole);
    pole.position.set(9, 3.5, 7);
    sg.add(pole);
    sg.position.set(st.x, gy, st.z);
    group.add(sg);
    colliders.push({ x: st.x - 14, y: gy + 2, z: st.z, hx: 4.5, hy: 2, hz: 3, yaw: 0 });
  }

  void x1;
  void z1;
  return { group, colliders, signalEntries: signalNodes.length };
}
