// Flocks of birds circling the player during daylight.
import * as THREE from 'three';

const COUNT = 36;

export class BirdFlock {
  readonly mesh: THREE.InstancedMesh;
  private data: { r: number; a: number; speed: number; h: number; phase: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor() {
    // Simple "V" bird silhouette with two flapping wings (wing geometry is scaled in Y per frame)
    const geo = new THREE.BufferGeometry();
    const v = new Float32Array([
      0, 0, 0.5,
      -0.6, 0, -0.3,
      0, 0, -0.1,
      0, 0, -0.1,
      0.6, 0, -0.3,
      0, 0, 0.5,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.9, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < COUNT; i++) {
      this.data.push({
        r: 60 + Math.random() * 200,
        a: Math.random() * Math.PI * 2,
        speed: (0.12 + Math.random() * 0.15) * (Math.random() < 0.5 ? -1 : 1),
        h: 45 + Math.random() * 70,
        phase: Math.random() * 10,
      });
    }
  }

  update(t: number, center: THREE.Vector3, visibility: number): void {
    this.mesh.visible = visibility > 0.05;
    if (!this.mesh.visible) return;
    for (let i = 0; i < COUNT; i++) {
      const d = this.data[i];
      d.a += d.speed * 0.016;
      const x = center.x + Math.cos(d.a) * d.r;
      const z = center.z + Math.sin(d.a) * d.r;
      const y = center.y + d.h + Math.sin(t * 0.7 + d.phase) * 4;
      const tx = -Math.sin(d.a) * Math.sign(d.speed);
      const tz = Math.cos(d.a) * Math.sign(d.speed);
      const yaw = Math.atan2(tx, tz);
      this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI);
      const flap = 0.6 + 0.4 * Math.sin(t * 9 + d.phase);
      this.p.set(x, y, z);
      this.s.set(1 + flap * 0.4, 1, 1 + flap * 0.2);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
