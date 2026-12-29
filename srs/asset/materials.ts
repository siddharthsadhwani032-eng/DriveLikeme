// Shared PBR materials. Created once and reused by every chunk to keep draw state small.
import * as THREE from 'three';
import { asphaltTexture, concreteTexture, paintTexture, terrainDetailTexture } from './textures';

export interface SharedMaterials {
  terrain: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  marking: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  tunnel: THREE.MeshStandardMaterial;
  glassDark: THREE.MeshStandardMaterial;
  lampOn: THREE.MeshStandardMaterial;
  lampOff: THREE.MeshStandardMaterial;
  streetLamp: THREE.MeshStandardMaterial;
  pole: THREE.MeshStandardMaterial;
  whitePaint: THREE.MeshStandardMaterial;
  redLamp: THREE.MeshStandardMaterial;
  amberLamp: THREE.MeshStandardMaterial;
  greenLamp: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  pine: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  checkpoint: THREE.MeshBasicMaterial;
  facade: THREE.MeshStandardMaterial;
  houseWall: THREE.MeshStandardMaterial;
  redRoof: THREE.MeshStandardMaterial;
  station: THREE.MeshStandardMaterial;
  stationCanopy: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
}

let cached: SharedMaterials | null = null;

export function getMaterials(): SharedMaterials {
  if (cached) return cached;
  const asphalt = asphaltTexture();
  const detail = terrainDetailTexture();
  const concreteMap = concreteTexture();
  const terrain = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0,
    map: detail,
  });
  const road = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphalt,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.6,
  });
  const marking = new THREE.MeshStandardMaterial({
    color: 0xf2f2ee,
    map: paintTexture(),
    roughness: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xbbbbb8, map: concreteMap, roughness: 0.9 });
  const tunnel = new THREE.MeshStandardMaterial({ color: 0x555552, roughness: 0.85, side: THREE.DoubleSide });
  const glassDark = new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.5 });
  const lampOn = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd9a0, emissiveIntensity: 0 });
  const lampOff = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.4 });
  const streetLamp = new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc070, emissiveIntensity: 0 });
  const pole = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.55, metalness: 0.6 });
  const whitePaint = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 });
  const redLamp = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 0 });
  const amberLamp = new THREE.MeshStandardMaterial({ color: 0x402a00, emissive: 0xffa000, emissiveIntensity: 0 });
  const greenLamp = new THREE.MeshStandardMaterial({ color: 0x003a10, emissive: 0x10ff50, emissiveIntensity: 0 });
  const trunk = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 });
  const pine = new THREE.MeshStandardMaterial({ color: 0x1f4a25, roughness: 0.85 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.8 });
  const grass = new THREE.MeshStandardMaterial({ color: 0x5a8a36, roughness: 0.9, side: THREE.DoubleSide });
  const roof = new THREE.MeshStandardMaterial({ color: 0x5a3e33, roughness: 0.75 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xaab0b8, roughness: 0.35, metalness: 0.9 });
  const checkpoint = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const facade = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05 });
  const houseWall = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const redRoof = new THREE.MeshStandardMaterial({ color: 0x8a3a2a, roughness: 0.7 });
  const station = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5 });
  const stationCanopy = new THREE.MeshStandardMaterial({ color: 0xd42a1c, roughness: 0.4, metalness: 0.2 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  cached = {
    terrain,
    road,
    marking,
    concrete,
    tunnel,
    glassDark,
    lampOn,
    lampOff,
    streetLamp,
    pole,
    whitePaint,
    redLamp,
    amberLamp,
    greenLamp,
    trunk,
    pine,
    leaf,
    grass,
    roof,
    metal,
    checkpoint,
    facade,
    houseWall,
    redRoof,
    station,
    stationCanopy,
    white,
  };
  return cached;
}
