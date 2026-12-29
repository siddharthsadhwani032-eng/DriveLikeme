// Rapier 3D physics wrapper: initialisation, fixed-step simulation and collider helpers.
import RAPIER from '@dimforge/rapier3d-compat';
import { COLLIDER_SEGS, CHUNK_SIZE } from '../world/constants';
import type { BoxCollider } from '../world/roadMesh';

export type RapierModule = typeof RAPIER;
export type RWorld = RAPIER.World;
export type RBody = RAPIER.RigidBody;

let initPromise: Promise<RapierModule> | null = null;

export function initRapier(): Promise<RapierModule> {
  if (!initPromise) {
    initPromise = RAPIER.init().then(() => RAPIER);
  }
  return initPromise;
}

export const FIXED_DT = 1 / 120;

export class PhysicsWorld {
  readonly R: RapierModule;
  readonly world: RWorld;
  private acc = 0;

  constructor(R: RapierModule) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
  }

  /** Advances physics by a frame time, calling `pre` before each fixed substep. */
  step(frameDt: number, pre: (dt: number) => void): void {
    this.acc += Math.min(frameDt, 0.05);
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 8) {
      pre(FIXED_DT);
      this.world.step();
      this.acc -= FIXED_DT;
      steps++;
    }
    if (steps >= 8) this.acc = 0;
  }

  /** Heightfield collider for a terrain chunk. heights are column-major (see terrainChunk.ts). */
  addHeightfield(ox: number, oz: number, heights: Float32Array): RAPIER.Collider {
    const desc = this.R.ColliderDesc.heightfield(
      COLLIDER_SEGS + 1,
      COLLIDER_SEGS + 1,
      heights,
      { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE }, 0 as never,
    )
      .setTranslation(ox + CHUNK_SIZE / 2, 0, oz + CHUNK_SIZE / 2)
      .setFriction(0.9)
      .setRestitution(0.05);
    return this.world.createCollider(desc);
  }

  addBoxColliders(list: BoxCollider[], out: RAPIER.Collider[]): void {
    for (const b of list) {
      const rot = yawQuat(b.yaw);
      const desc = this.R.ColliderDesc.cuboid(Math.max(b.hx, 0.05), Math.max(b.hy, 0.05), Math.max(b.hz, 0.05))
        .setTranslation(b.x, b.y, b.z)
        .setRotation(rot)
        .setFriction(0.6);
      out.push(this.world.createCollider(desc));
    }
  }

  removeCollider(c: RAPIER.Collider): void {
    if (this.world.getCollider(c.handle)) this.world.removeCollider(c, false);
  }

  removeBody(b: RBody): void {
    this.world.removeRigidBody(b);
  }

  /** Kinematic box used by AI traffic so the player collides with it. */
  createKinematicBox(hx: number, hy: number, hz: number): RBody {
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(this.R.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.5).setRestitution(0.1), body);
    return body;
  }
}

export function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const h = yaw * 0.5;
  return { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) };
}
