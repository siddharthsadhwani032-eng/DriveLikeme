// Camera system: chase, cockpit, hood, front bumper and cinematic orbit modes with smooth
// damping, mode transitions, speed-dependent FOV, shake and impact kicks.
import * as THREE from 'three';
import type { CarVisual } from '../vehicles/carModel';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'bumper' | 'cinematic';
export const CAMERA_MODES: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'cinematic'];
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  cockpit: 'Cockpit',
  hood: 'Hood',
  bumper: 'Bumper',
  cinematic: 'Cinematic',
};

export interface CarPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speedKmh: number;
  visual: CarVisual;
  impact: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private initialized = false;
  private transition = 0;
  private orbit = 0;
  private fov = 60;
  private shake = 0;
  private kick = 0;
  private time = 0;
  focusDistance = 12;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.3, 9000);
  }

  setMode(m: CameraMode): void {
    if (m === this.mode) return;
    this.mode = m;
    this.transition = 0.6;
  }

  cycle(): CameraMode {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length]);
    return this.mode;
  }

  /** Jump instantly (used after respawn/reset). */
  snap(): void {
    this.initialized = false;
  }

  update(dt: number, car: CarPose): void {
    this.time += dt;
    const q = car.quaternion;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const origin = car.visual.root.position.clone();
    const sp = Math.min(1, car.speedKmh / 220);
    let targetPos = new THREE.Vector3();
    let targetLook = new THREE.Vector3();
    let fovT = 60;
    let stiff = 9;

    switch (this.mode) {
      case 'chase': {
        const dist = 6.2 + sp * 2.2;
        targetPos = origin.clone().addScaledVector(fwd, -dist).addScaledVector(up, 2.2 + sp * 0.4);
        targetLook = origin.clone().addScaledVector(fwd, 6).addScaledVector(up, 1.0);
        fovT = 60 + sp * 16;
        stiff = 7.5;
        break;
      }
      case 'cockpit': {
        const eye = car.visual.cockpit;
        targetPos = origin.clone().add(eye.clone().applyQuaternion(q));
        targetLook = targetPos.clone().addScaledVector(fwd, 30);
        fovT = 72 + sp * 4;
        stiff = 40;
        break;
      }
      case 'hood': {
        const h = car.visual.hood;
        targetPos = origin.clone().add(h.clone().applyQuaternion(q));
        targetLook = targetPos.clone().addScaledVector(fwd, 30).addScaledVector(up, -1.2);
        fovT = 68 + sp * 6;
        stiff = 22;
        break;
      }
      case 'bumper': {
        const b = car.visual.bumper;
        targetPos = origin.clone().add(b.clone().applyQuaternion(q));
        targetLook = targetPos.clone().addScaledVector(fwd, 20).addScaledVector(up, 0.2);
        fovT = 76 + sp * 6;
        stiff = 26;
        break;
      }
      case 'cinematic': {
        this.orbit += dt * 0.18;
        const r = 9 + Math.sin(this.time * 0.2) * 1.5;
        const a = this.orbit;
        const off = new THREE.Vector3(Math.cos(a) * r, 2.2 + Math.sin(this.time * 0.35) * 0.6, Math.sin(a) * r);
        targetPos = origin.clone().add(off);
        targetLook = origin.clone().addScaledVector(up, 0.9);
        fovT = 42;
        stiff = 4;
        break;
      }
    }

    if (!this.initialized) {
      this.pos.copy(targetPos);
      this.look.copy(targetLook);
      this.initialized = true;
      this.fov = fovT;
    }
    const k = this.transition > 0 ? 5 : stiff;
    this.transition = Math.max(0, this.transition - dt);
    const a = 1 - Math.exp(-dt * k);
    this.pos.lerp(targetPos, a);
    this.look.lerp(targetLook, 1 - Math.exp(-dt * (k + 3)));
    this.fov += (fovT - this.fov) * (1 - Math.exp(-dt * 3));

    // Shake: speed rumble + impact kicks
    this.shake = Math.min(1, sp * 0.25 + car.impact * 0.9);
    this.kick = Math.max(this.kick * Math.exp(-dt * 6), car.impact * 0.5);
    const amp = (this.mode === 'cockpit' ? 0.012 : 0.04) * this.shake + this.kick * 0.25;
    const sx = (Math.sin(this.time * 37.1) + Math.sin(this.time * 13.3) * 0.5) * amp;
    const sy = (Math.sin(this.time * 29.7) + Math.cos(this.time * 17.9) * 0.5) * amp;
    const offset = right.clone().multiplyScalar(sx).addScaledVector(up, sy);

    this.camera.position.copy(this.pos).add(offset);
    this.camera.up.copy(up.lerp(new THREE.Vector3(0, 1, 0), this.mode === 'chase' || this.mode === 'cinematic' ? 0.7 : 0.2)).normalize();
    this.camera.lookAt(this.look.clone().add(offset.clone().multiplyScalar(0.2)));
    if (this.fov !== this.camera.fov) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.focusDistance = this.camera.position.distanceTo(origin);
  }

  get modeLabel(): string {
    return CAMERA_LABELS[this.mode];
  }
}
