// Discoverable landmark structures placed in the chunks that contain them.
import * as THREE from 'three';
import { getMaterials } from '../assets/materials';
import { CHUNK_SIZE } from './constants';
import { heightAt } from './terrain';
import { LANDMARKS, type LandmarkDef } from './worldData';

export const windmillBlades: THREE.Object3D[] = [];

function inChunk(x: number, z: number, ix: number, iz: number): boolean {
  return Math.floor(x / CHUNK_SIZE) === ix && Math.floor(z / CHUNK_SIZE) === iz;
}

function build(def: LandmarkDef): THREE.Group {
  const mats = getMaterials();
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc23a2a, roughness: 0.5 });
  switch (def.kind) {
    case 'lighthouse': {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 34, 20), white);
      tower.position.y = 17;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 4, 20), red);
      band.position.y = 22;
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.2, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3c0, emissiveIntensity: 2.5 }));
      lamp.position.y = 35.5;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red);
      dome.position.y = 37.1;
      g.add(tower, band, lamp, dome);
      break;
    }
    case 'radio': {
      for (let k = 0; k < 3; k++) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 60, 6), mats.metal);
        const a = (k / 3) * Math.PI * 2;
        leg.position.set(Math.cos(a) * 2.2, 30, Math.sin(a) * 2.2);
        leg.rotation.set(Math.sin(a) * 0.05, 0, -Math.cos(a) * 0.05);
        g.add(leg);
      }
      for (let k = 0; k < 6; k++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2 - k * 0.2, 0.08, 4, 16), mats.metal);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 6 + k * 9;
        g.add(ring);
      }
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff2020, emissiveIntensity: 3 }));
      beacon.position.y = 62;
      g.add(beacon);
      break;
    }
    case 'windmill': {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.5, 16, 12), white);
      tower.position.y = 8;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(4, 3, 12), red);
      cap.position.y = 17.5;
      const hub = new THREE.Group();
      hub.position.set(0, 15, 3.4);
      for (let k = 0; k < 4; k++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.6, 11, 0.12), new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.6 }));
        blade.position.y = 5.5;
        const arm = new THREE.Group();
        arm.rotation.z = (k * Math.PI) / 2;
        arm.add(blade);
        hub.add(arm);
      }
      windmillBlades.push(hub);
      g.add(tower, cap, hub);
      break;
    }
    case 'tower': {
      const body = new THREE.Mesh(new THREE.BoxGeometry(26, 210, 26), new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.25, metalness: 0.4 }));
      body.position.y = 105;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 40, 6), mats.metal);
      spire.position.y = 230;
      g.add(body, spire);
      break;
    }
    case 'viewpoint': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x8b8a84, roughness: 0.9 }));
      base.position.y = 0.3;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 0.12), mats.metal);
      rail.position.set(0, 1.2, -4);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(4, 1.4, 0.2), new THREE.MeshStandardMaterial({ color: 0x2f6f4e, roughness: 0.6 }));
      sign.position.set(0, 2.6, 4.3);
      g.add(base, rail, sign);
      break;
    }
    case 'stadium': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(60, 12, 8, 48), new THREE.MeshStandardMaterial({ color: 0xbeb8ab, roughness: 0.85 }));
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(1, 1, 0.6);
      ring.position.y = 10;
      const pitch = new THREE.Mesh(new THREE.PlaneGeometry(90, 55), new THREE.MeshStandardMaterial({ color: 0x3f8a33, roughness: 0.9 }));
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.y = 0.2;
      g.add(ring, pitch);
      break;
    }
  }
  return g;
}

export function buildLandmarksChunk(ix: number, iz: number): THREE.Group {
  const group = new THREE.Group();
  for (const def of LANDMARKS) {
    if (!inChunk(def.x, def.z, ix, iz)) continue;
    const g = build(def);
    g.position.set(def.x, heightAt(def.x, def.z), def.z);
    group.add(g);
  }
  return group;
}

export function landmarkAt(x: number, z: number): LandmarkDef | undefined {
  return LANDMARKS.find((l) => Math.hypot(l.x - x, l.z - z) < 1);
}
