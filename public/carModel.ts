// Procedural, detailed car model. Built from extruded side profiles per body style, with
// glass, wheels (tyre, rim, spokes, brake disc, caliper), lights, indicators and interior.
// If a GLB model is supplied in public/models/<id>.glb it is used instead (see loadCarGLB).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarSpec, CarStyle } from './carSpecs';

export interface CarVisual {
  root: THREE.Group;
  body: THREE.Group; // everything that is exterior bodywork (hidden in cockpit view)
  interior: THREE.Group;
  wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean; left: boolean }[];
  brakeMat: THREE.MeshStandardMaterial;
  headMats: THREE.MeshStandardMaterial[];
  indicatorMats: { left: THREE.MeshStandardMaterial[]; right: THREE.MeshStandardMaterial[] };
  paintMat: THREE.MeshPhysicalMaterial;
  height: number;
  cockpit: THREE.Vector3;
  hood: THREE.Vector3;
  bumper: THREE.Vector3;
  headlightPos: THREE.Vector3[];
  fromGLB: boolean;
}

// Side profiles (u: +1 front .. -1 rear, y: metres above ground)
const PROFILE: Record<CarStyle, { bodyBottom: number; body: [number, number][]; cabin: [number, number][]; glassBand: number[] }> = {
  coupe: {
    bodyBottom: 0.3,
    body: [[1, 0.5], [0.94, 0.6], [0.4, 0.78], [0.0, 0.8], [-0.6, 0.82], [-1, 0.72]],
    cabin: [[0.44, 0.8], [0.12, 1.12], [-0.32, 1.22], [-0.66, 1.2], [-0.86, 0.82]],
    glassBand: [0.86, 1.1],
  },
  hyper: {
    bodyBottom: 0.26,
    body: [[1, 0.44], [0.95, 0.5], [0.2, 0.64], [-0.7, 0.7], [-1, 0.6]],
    cabin: [[0.32, 0.64], [0.02, 0.96], [-0.46, 1.07], [-0.72, 0.7]],
    glassBand: [0.7, 0.95],
  },
  suv: {
    bodyBottom: 0.36,
    body: [[1, 0.6], [0.96, 0.92], [0.3, 1.0], [-1, 1.0]],
    cabin: [[0.9, 0.98], [0.4, 1.7], [-0.7, 1.74], [-0.98, 0.98]],
    glassBand: [1.08, 1.6],
  },
  hatch: {
    bodyBottom: 0.3,
    body: [[1, 0.55], [0.9, 0.85], [0.2, 0.9], [-1, 0.9]],
    cabin: [[0.7, 0.88], [0.3, 1.36], [-0.8, 1.42], [-0.98, 0.95]],
    glassBand: [0.95, 1.3],
  },
};

function extrudeProfile(points: [number, number][], hx: number, width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([u, y], i) => {
    const x = u * hx;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.translate(0, 0, -width / 2);
  // Map shape (x: length, y: height, z: width) -> world (x: width, y: height, z: -length)
  geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1));
  geo.computeVertexNormals();
  return geo;
}

function makeWheel(r: number, width: number, paint: THREE.Material, rubber: THREE.Material, metal: THREE.Material, brake: THREE.Material, left: boolean) {
  const spin = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 36, 1), rubber);
  tyre.rotation.z = Math.PI / 2;
  spin.add(tyre);
  const sideWall = new THREE.Mesh(new THREE.TorusGeometry(r * 0.86, r * 0.1, 8, 36), rubber);
  sideWall.rotation.y = Math.PI / 2;
  sideWall.position.x = (width / 2) * (left ? -1 : 1) * 0.7;
  spin.add(sideWall);
  const rimR = r * 0.64;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, width * 0.9, 24, 1, true), metal);
  rim.rotation.z = Math.PI / 2;
  spin.add(rim);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, 0.04, 24), metal);
  face.rotation.z = Math.PI / 2;
  face.position.x = (width / 2) * (left ? -1 : 1);
  spin.add(face);
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(width * 0.95, rimR * 0.25, rimR * 0.5), paint);
    sp.position.y = 0;
    sp.rotation.x = (k / 5) * Math.PI * 2;
    const arm = new THREE.Group();
    arm.rotation.x = (k / 5) * Math.PI * 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(width * 0.5, rimR * 0.8, rimR * 0.18), metal);
    blade.position.set(0, rimR * 0.45, 0);
    blade.rotation.x = 0;
    arm.add(blade);
    arm.rotation.z = 0;
    spin.add(arm);
    void sp;
  }
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.05, 32), brake);
  disc.rotation.z = Math.PI / 2;
  disc.position.x = (width / 2) * (left ? -1 : 1) * 0.6;
  spin.add(disc);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.1, r * 0.32, r * 0.42), new THREE.MeshStandardMaterial({ color: 0xc81010, roughness: 0.4, metalness: 0.2 }));
  caliper.position.set((width / 2) * (left ? -1 : 1) * 0.6 + (left ? 0.02 : -0.02), r * 0.25, 0);
  spin.add(caliper);
  return spin;
}

export function buildCarVisual(spec: CarSpec): CarVisual {
  const L = spec.length;
  const W = spec.width;
  const hx = L / 2;
  const prof = PROFILE[spec.style];
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.paint,
    metalness: 0.62,
    roughness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.5,
  });
  const accentMat = new THREE.MeshStandardMaterial({ color: spec.accent, roughness: 0.5, metalness: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1116, roughness: 0.05, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.85, envMapIntensity: 1.6 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.6, metalness: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.15, metalness: 1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb7bcc4, roughness: 0.3, metalness: 1 });
  const brakeDisc = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.5, metalness: 0.8 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.25, roughness: 0.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.15, roughness: 0.2 });
  const drlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f2ff, emissiveIntensity: 1.2 });
  const indMat = new THREE.MeshStandardMaterial({ color: 0x553300, emissive: 0xff9000, emissiveIntensity: 0 });
  const indMat2 = new THREE.MeshStandardMaterial({ color: 0x553300, emissive: 0xff9000, emissiveIntensity: 0 });
  const seat = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.9 });
  const dash = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.7 });

  const root = new THREE.Group();
  const body = new THREE.Group();
  const interior = new THREE.Group();
  root.add(body, interior);

  const bodyTop = prof.body;
  const bodyPoints: [number, number][] = [[-1, prof.bodyBottom], [1, prof.bodyBottom], ...bodyTop];
  const lower = new THREE.Mesh(extrudeProfile(bodyPoints, hx, W * 0.98, 0.07), paintMat);
  lower.castShadow = true;
  lower.receiveShadow = true;
  body.add(lower);

  // Cabin: paint roof shell and glass band
  const cabinPts = prof.cabin;
  const roof = new THREE.Mesh(extrudeProfile(cabinPts, hx, W * 0.8, 0.05), paintMat);
  roof.castShadow = true;
  body.add(roof);
  const glassPts: [number, number][] = [];
  const [gLo, gHi] = prof.glassBand;
  cabinPts.forEach(([u, y]) => glassPts.push([u * 0.995, Math.min(Math.max(y - 0.06, gLo), gHi)]));
  const glassBand = new THREE.Mesh(extrudeProfile(glassPts, hx, W * 0.84, 0.01), glass);
  body.add(glassBand);

  // Front grille, bumper, lights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, 0.22, 0.05), trim);
  grille.position.set(0, prof.bodyBottom + 0.35, -hx - 0.02);
  body.add(grille);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.3, 0.2), trim);
  bumperF.position.set(0, prof.bodyBottom + 0.05, -hx - 0.06);
  body.add(bumperF);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.3, 0.2), trim);
  bumperR.position.set(0, prof.bodyBottom + 0.05, hx + 0.05);
  body.add(bumperR);
  const headLightPos: THREE.Vector3[] = [];
  const headY = prof.bodyBottom + (spec.style === 'suv' ? 0.55 : 0.36);
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.1), headMat);
    hl.position.set(s * W * 0.34, headY, -hx + 0.08);
    body.add(hl);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.05), drlMat);
    drl.position.set(s * W * 0.34, headY + 0.1, -hx + 0.03);
    body.add(drl);
    headLightPos.push(new THREE.Vector3(s * W * 0.34, headY, -hx - 0.05));
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.06), s < 0 ? indMat : indMat2);
    ind.position.set(s * W * 0.46, headY - 0.02, -hx + 0.04);
    body.add(ind);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), brakeMat);
    tail.position.set(s * W * 0.34, headY + 0.02, hx - 0.02);
    body.add(tail);
    const tailInd = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.05), s < 0 ? indMat : indMat2);
    tailInd.position.set(s * W * 0.46, headY, hx - 0.02);
    body.add(tailInd);
  }
  // Exhausts
  for (const s of [-1, 1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 12), chrome);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(s * W * 0.22, prof.bodyBottom + 0.03, hx + 0.02);
    body.add(ex);
  }
  // Side mirrors
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.1), paintMat);
    m.position.set(s * (W * 0.5 + 0.08), prof.bodyBottom + 0.9 + (spec.style === 'suv' ? 0.5 : 0), -hx * 0.2);
    body.add(m);
  }
  // Hyper spoiler
  if (spec.style === 'hyper') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.04, 0.4), accentMat);
    wing.position.set(0, 0.95, hx - 0.25);
    body.add(wing);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), accentMat);
      post.position.set(s * W * 0.3, 0.8, hx - 0.25);
      body.add(post);
    }
  }
  // Rear diffuser / hatch glass
  if (spec.style === 'hatch') {
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.5, 0.05), glass);
    hatch.position.set(0, 1.0, hx - 0.03);
    body.add(hatch);
  }
  // Rocker / underbody plate
  const under = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.06, L * 0.92), trim);
  under.position.y = prof.bodyBottom - 0.02;
  body.add(under);

  // Interior
  const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.5), seat);
  seatL.position.set(-W * 0.22, prof.bodyBottom + 0.45, -0.05 * hx + 0.25);
  const seatR = seatL.clone();
  seatR.position.x = W * 0.22;
  const dashBoard = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.3, 0.5), dash);
  dashBoard.position.set(0, prof.bodyBottom + 0.7, -hx * 0.45);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 24), trim);
  wheelRim.position.set(-W * 0.22, prof.bodyBottom + 0.85, -hx * 0.35);
  wheelRim.rotation.x = -0.5;
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.02), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: 0x1a4a7a, emissiveIntensity: 0.6 }));
  screen.position.set(0, prof.bodyBottom + 0.85, -hx * 0.4 + 0.02);
  interior.add(seatL, seatR, dashBoard, wheelRim, screen);
  // Floor & headliner (visible from cockpit)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.02, L * 0.6), dash);
  floor.position.y = prof.bodyBottom + 0.02;
  interior.add(floor);

  // Wheels
  const r = spec.wheelRadius;
  const wheelW = spec.style === 'suv' ? 0.3 : 0.26;
  const wheels: CarVisual['wheels'] = [];
  const tireRubber = rubber;
  const posList: [number, number, boolean, boolean][] = [
    [-spec.track / 2, -spec.wheelbase / 2, true, true],
    [spec.track / 2, -spec.wheelbase / 2, true, false],
    [-spec.track / 2, spec.wheelbase / 2, false, true],
    [spec.track / 2, spec.wheelbase / 2, false, false],
  ];
  for (const [x, z, front, left] of posList) {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spin = makeWheel(r, wheelW, rimMat, tireRubber, rimMat, brakeDisc, left);
    pivot.add(spin);
    // Wheel arch shadow
    const arch = new THREE.Mesh(new THREE.TorusGeometry(r * 1.05, 0.05, 6, 24, Math.PI), trim);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(0, 0.0, 0);
    pivot.add(arch);
    root.add(pivot);
    wheels.push({ pivot, spin, front, left });
  }
  body.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });

  const height = prof.cabin.reduce((m, p) => Math.max(m, p[1]), 0);
  const cockpit = new THREE.Vector3(-W * 0.22, prof.bodyBottom + 0.85, -hx * 0.05 + 0.2);
  const hood = new THREE.Vector3(0, prof.bodyBottom + 0.95, -hx * 0.55);
  const bumper = new THREE.Vector3(0, 0.45, -hx - 0.2);
  return {
    root,
    body,
    interior,
    wheels,
    brakeMat,
    headMats: [headMat, drlMat],
    indicatorMats: { left: [indMat], right: [indMat2] },
    paintMat,
    height,
    cockpit,
    hood,
    bumper,
    headlightPos: headLightPos,
    fromGLB: false,
  };
}

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, Promise<THREE.Group | null>>();

/** Tries to load public/models/<id>.glb. Resolves null when unavailable (procedural model is used). */
export function loadCarGLB(id: string): Promise<THREE.Group | null> {
  if (!glbCache.has(id)) {
    glbCache.set(
      id,
      new Promise((resolve) => {
        gltfLoader.load(
          `models/${id}.glb`,
          (g) => resolve(g.scene),
          undefined,
          () => resolve(null),
        );
      }),
    );
  }
  return glbCache.get(id)!;
}
