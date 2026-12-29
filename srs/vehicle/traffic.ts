// AI traffic: cars follow the road graph along their lanes, obey traffic signals, keep
// distance from the car ahead and respawn near the player. Traffic is drawn with
// instanced meshes; each car also has a kinematic physics box so the player can collide.
import * as THREE from 'three';
import type { RoadEdge, RoadNetwork } from '../world/roadNetwork';
import { signalAxisState, type Axis } from '../world/cityGen';
import type { PhysicsWorld, RBody } from '../physics/physics';
import { yawQuat } from '../physics/physics';

const PALETTE = ['#e8e8e8', '#1c1f24', '#8c1c22', '#2a4d8f', '#c9c9c4', '#5b6670', '#d6a21f', '#2e6b4f', '#f0f0f0', '#7a3f9a'];
const MAX_AGENTS = 46;

interface Agent {
  edge: RoadEdge;
  dir: 1 | -1;
  d: number;
  speed: number;
  desired: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
  body: RBody;
  hold: number;
}

export class TrafficSystem {
  readonly bodies: THREE.InstancedMesh;
  readonly cabins: THREE.InstancedMesh;
  private agents: Agent[] = [];
  private net: RoadNetwork;
  private pw: PhysicsWorld;
  private count = 0;
  private scene: THREE.Scene;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private tmpC = new THREE.Color();

  constructor(scene: THREE.Scene, net: RoadNetwork, pw: PhysicsWorld) {
    this.scene = scene;
    this.net = net;
    this.pw = pw;
    const bodyGeo = new THREE.BoxGeometry(1.9, 0.9, 4.4);
    bodyGeo.translate(0, 0.55, 0);
    const cabGeo = new THREE.BoxGeometry(1.65, 0.6, 2.3);
    cabGeo.translate(0, 1.2, -0.1);
    this.bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 }), MAX_AGENTS);
    this.cabins = new THREE.InstancedMesh(cabGeo, new THREE.MeshStandardMaterial({ color: 0x0d1116, roughness: 0.1, metalness: 0.4 }), MAX_AGENTS);
    this.bodies.castShadow = true;
    this.cabins.castShadow = true;
    this.bodies.count = 0;
    this.cabins.count = 0;
    this.bodies.frustumCulled = false;
    this.cabins.frustumCulled = false;
    scene.add(this.bodies, this.cabins);
  }

  setCount(n: number, player: THREE.Vector3): void {
    const target = Math.max(0, Math.min(MAX_AGENTS, Math.round(n)));
    while (this.agents.length < target) this.agents.push(this.spawnAgent(player));
    while (this.agents.length > target) {
      const a = this.agents.pop()!;
      this.pw.removeBody(a.body);
    }
    this.count = target;
    this.bodies.count = target;
    this.cabins.count = target;
    this.agents.forEach((a, i) => {
      this.bodies.setColorAt(i, this.tmpC.set(a.color));
    });
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
  }

  private spawnAgent(player: THREE.Vector3): Agent {
    const body = this.pw.world.createRigidBody(this.pw.R.RigidBodyDesc.kinematicPositionBased());
    this.pw.world.createCollider(this.pw.R.ColliderDesc.cuboid(0.95, 0.8, 2.2).setFriction(0.5), body);
    const a: Agent = {
      edge: this.net.edges[0],
      dir: 1,
      d: 0,
      speed: 0,
      desired: 12,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      color: parseInt(PALETTE[Math.floor(Math.random() * PALETTE.length)].slice(1), 16),
      body,
      hold: 0,
    };
    this.placeRandom(a, player);
    return a;
  }

  private placeRandom(a: Agent, player: THREE.Vector3): void {
    const edges = this.net.edges;
    for (let tries = 0; tries < 40; tries++) {
      const e = edges[Math.floor(Math.random() * edges.length)];
      const d = Math.random() * e.length;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const s = this.sampleAt(e, d);
      const dist = Math.hypot(s.x - player.x, s.z - player.z);
      if (tries < 39 && (dist < 130 || dist > 380)) continue;
      a.edge = e;
      a.d = d;
      a.dir = dir;
      a.speed = 8 + Math.random() * 6;
      a.desired = a.speed;
      a.hold = 0;
      return;
    }
    a.edge = edges[0];
    a.d = 0;
    a.dir = 1;
  }

  private sampleAt(e: RoadEdge, d: number): { x: number; y: number; z: number; tx: number; tz: number; hw: number } {
    const S = e.samples;
    let lo = 0;
    let hi = S.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid].dist <= d) lo = mid;
      else hi = mid;
    }
    const a = S[lo];
    const b = S[Math.min(hi, S.length - 1)];
    const L = Math.max(1e-3, b.dist - a.dist);
    const t = Math.min(1, Math.max(0, (d - a.dist) / L));
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      tx: a.tx,
      tz: a.tz,
      hw: a.hw,
    };
  }

  update(dt: number, player: THREE.Vector3, time: number): void {
    if (this.count === 0) return;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const dp = Math.hypot(a.x - player.x, a.z - player.z);
      if (dp > 460 || (a.d === 0 && a.speed === 0 && false)) {
        this.placeRandom(a, player);
      }
      // Desired speed by road type
      const speedLimit = a.edge.type === 'highway' ? 27 : a.edge.type === 'city' ? 13 : 17;
      let target = speedLimit + ((i * 7) % 5);

      // Car following: look for a leader in the same lane ahead
      for (let j = 0; j < this.agents.length; j++) {
        if (j === i) continue;
        const b = this.agents[j];
        if (b.edge !== a.edge || b.dir !== a.dir) continue;
        const gap = (b.d - a.d) * a.dir;
        if (gap > 0 && gap < 14) target = Math.min(target, b.speed * 0.9);
      }

      // Traffic lights at the approaching junction
      const endNodeId = a.dir === 1 ? a.edge.b : a.edge.a;
      const node = this.net.nodes.get(endNodeId);
      const distToEnd = a.dir === 1 ? a.edge.length - a.d : a.d;
      if (node && node.signalized && distToEnd < 40) {
        const tx = a.edge.samples[0].tx;
        const tz = a.edge.samples[0].tz;
        const axis: Axis = Math.abs(tz) > Math.abs(tx) ? 'ns' : 'ew';
        const st = signalAxisState(endNodeId, axis, time);
        if ((st === 'red' || (st === 'amber' && distToEnd > 8)) && distToEnd > 3 && distToEnd < 40) {
          const stopDist = Math.max(0.5, distToEnd - 4);
          target = Math.min(target, Math.sqrt(2 * 5 * stopDist));
        }
      }
      // Smooth acceleration
      if (a.speed < target) a.speed = Math.min(target, a.speed + 2.6 * dt);
      else a.speed = Math.max(target, a.speed - 6 * dt);
      a.speed = Math.max(0, a.speed);
      a.desired = target;

      // Advance along the edge
      a.d += a.dir * a.speed * dt;
      if (a.d > a.edge.length || a.d < 0) {
        const nodeId = a.dir === 1 ? a.edge.b : a.edge.a;
        const node2 = this.net.nodes.get(nodeId)!;
        const options = node2.adj.filter((o) => o.edge !== a.edge.id || node2.adj.length === 1);
        const pick = options[Math.floor(Math.random() * options.length)] ?? node2.adj[0];
        const overflow = a.d > a.edge.length ? a.d - a.edge.length : -a.d;
        a.edge = this.net.edges[pick.edge];
        // Orientation: starts at node2
        if (a.edge.a === nodeId) {
          a.dir = 1;
          a.d = overflow;
        } else {
          a.dir = -1;
          a.d = a.edge.length - overflow;
        }
        a.d = Math.max(0, Math.min(a.edge.length, a.d));
      }

      // Pose
      const s = this.sampleAt(a.edge, a.d);
      const ux = s.tx * a.dir;
      const uz = s.tz * a.dir;
      const lane = a.edge.type === 'city' ? 2.0 : 2.4;
      const rx = -uz;
      const rz = ux;
      a.x = s.x + rx * lane;
      a.z = s.z + rz * lane;
      a.y = s.y + 0.1;
      a.yaw = Math.atan2(-ux, -uz);
      const dx = a.x - player.x;
      const dz = a.z - player.z;
      void dx;
      void dz;
    }

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      this.p.set(a.x, a.y, a.z);
      this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw);
      this.m.compose(this.p, this.q, this.s);
      this.bodies.setMatrixAt(i, this.m);
      this.cabins.setMatrixAt(i, this.m);
      a.body.setNextKinematicTranslation({ x: a.x, y: a.y + 0.8, z: a.z });
      a.body.setNextKinematicRotation(yawQuat(a.yaw));
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.cabins.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const a of this.agents) this.pw.removeBody(a.body);
    this.agents = [];
    this.scene.remove(this.bodies, this.cabins);
  }
}
