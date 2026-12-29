// Rain streaks (GPU-animated line segments around the camera) and tyre water splashes.
import * as THREE from 'three';

const DROPS = 9000;
const BOX = { x: 70, y: 36, z: 70 };

export class RainSystem {
  readonly lines: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  private splashPoints: THREE.Points;
  private splashPos: Float32Array;
  private splashVel: Float32Array;
  private splashLife: Float32Array;
  private splashIdx = 0;
  private splashMat: THREE.PointsMaterial;
  private time = 0;
  intensity = 0;

  constructor() {
    const seeds = new Float32Array(DROPS * 2 * 4);
    const ends = new Float32Array(DROPS * 2);
    for (let i = 0; i < DROPS; i++) {
      const sx = Math.random();
      const sy = Math.random();
      const sz = Math.random();
      const sw = Math.random();
      for (let e = 0; e < 2; e++) {
        const k = (i * 2 + e) * 4;
        seeds[k] = sx;
        seeds[k + 1] = sy;
        seeds[k + 2] = sz;
        seeds[k + 3] = sw;
        ends[i * 2 + e] = e;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 2 * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uIntensity: { value: 0 },
        uBox: { value: new THREE.Vector3(BOX.x, BOX.y, BOX.z) },
        uWind: { value: 0.2 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        attribute float aEnd;
        uniform float uTime; uniform vec3 uCam; uniform float uIntensity; uniform vec3 uBox; uniform float uWind;
        varying float vA;
        void main() {
          vec3 base = aSeed.xyz * uBox;
          float speed = 26.0 + aSeed.w * 10.0;
          float fall = mod(base.y - uTime * speed, uBox.y);
          vec3 rel = vec3(mod(base.x - uCam.x + uBox.x * 0.5, uBox.x) - uBox.x * 0.5,
                          fall - uBox.y * 0.5,
                          mod(base.z - uCam.z + uBox.z * 0.5, uBox.z) - uBox.z * 0.5);
          rel.x += uWind * 6.0 * (fall / uBox.y);
          // streak: top & bottom point along velocity
          rel += vec3(uWind * 2.5, 0.0, 0.0) * 0.0;
          vec3 streak = vec3(uWind * 1.2, -1.6, 0.0);
          vec3 p = uCam + rel + vec3(0.0, uBox.y * 0.4, 0.0) + streak * aEnd * 1.0;
          float visible = step(aSeed.w, uIntensity);
          vA = visible * (0.22 + 0.2 * aEnd);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          if (vA <= 0.001) discard;
          gl_FragColor = vec4(vec3(0.72, 0.78, 0.86), vA);
        }
      `,
    });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;

    const N = 260;
    this.splashPos = new Float32Array(N * 3);
    this.splashVel = new Float32Array(N * 3);
    this.splashLife = new Float32Array(N);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.splashPos, 3));
    this.splashMat = new THREE.PointsMaterial({ color: 0xcfe3ff, size: 0.18, transparent: true, opacity: 0.6, depthWrite: false, sizeAttenuation: true });
    this.splashPoints = new THREE.Points(sg, this.splashMat);
    this.splashPoints.frustumCulled = false;
    this.splashPoints.visible = false;
  }

  addTo(scene: THREE.Scene): void {
    scene.add(this.lines);
    scene.add(this.splashPoints);
  }

  /** Emit tyre splash particles at a contact point. */
  splash(p: THREE.Vector3, strength: number): void {
    for (let k = 0; k < 2; k++) {
      const i = this.splashIdx;
      this.splashIdx = (this.splashIdx + 1) % this.splashLife.length;
      this.splashPos[i * 3] = p.x;
      this.splashPos[i * 3 + 1] = p.y + 0.1;
      this.splashPos[i * 3 + 2] = p.z;
      const a = Math.random() * Math.PI * 2;
      const s = 1.2 + Math.random() * 2.5 * strength;
      this.splashVel[i * 3] = Math.cos(a) * s;
      this.splashVel[i * 3 + 1] = 2 + Math.random() * 3 * strength;
      this.splashVel[i * 3 + 2] = Math.sin(a) * s;
      this.splashLife[i] = 0.5 + Math.random() * 0.4;
    }
  }

  update(dt: number, cam: THREE.Vector3, intensity: number, wind: number): void {
    this.time += dt;
    this.intensity += (intensity - this.intensity) * Math.min(1, dt * 2);
    this.lines.visible = this.intensity > 0.02;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uCam.value.copy(cam);
    this.mat.uniforms.uIntensity.value = this.intensity;
    this.mat.uniforms.uWind.value = wind;
    // Splashes
    let any = false;
    for (let i = 0; i < this.splashLife.length; i++) {
      if (this.splashLife[i] <= 0) {
        this.splashPos[i * 3 + 1] = -100;
        continue;
      }
      any = true;
      this.splashLife[i] -= dt;
      this.splashVel[i * 3 + 1] -= 9.8 * dt;
      this.splashPos[i * 3] += this.splashVel[i * 3] * dt;
      this.splashPos[i * 3 + 1] += this.splashVel[i * 3 + 1] * dt;
      this.splashPos[i * 3 + 2] += this.splashVel[i * 3 + 2] * dt;
      if (this.splashPos[i * 3 + 1] < 0.02) {
        this.splashPos[i * 3 + 1] = -100;
        this.splashLife[i] = 0;
      }
    }
    this.splashPoints.visible = any;
    (this.splashPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}
