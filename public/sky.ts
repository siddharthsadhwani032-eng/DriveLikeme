// Procedural dynamic sky: gradient, sun disc & glow, moon, stars, volumetric-looking
// FBM clouds with coverage driven by weather, and lightning flashes.
import * as THREE from 'three';

export const skyUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSunInt: { value: 3 },
  uDay: { value: 1 },
  uNight: { value: 0 },
  uCloud: { value: 0.3 },
  uStorm: { value: 0 },
  uTime: { value: 0 },
  uZenith: { value: new THREE.Color(0.2, 0.4, 0.8) },
  uHorizon: { value: new THREE.Color(0.6, 0.75, 0.9) },
  uFlash: { value: 0 },
};

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w; // far plane
}
`;

const frag = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uSunCol; uniform float uSunInt;
uniform float uDay; uniform float uNight; uniform float uCloud; uniform float uStorm;
uniform float uTime; uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uFlash;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i); float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, -1.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, pow(max(up, 0.0), 0.5));
  sky = mix(sky, uHorizon * 0.55, smoothstep(0.02, -0.25, up));

  float sd = max(dot(d, uSunDir), 0.0);
  float sunUp = smoothstep(-0.05, 0.12, uSunDir.y);
  vec3 glow = uSunCol * (pow(sd, 6.0) * 0.5 + pow(sd, 90.0) * 1.2);
  sky += glow * uSunInt * 0.22 * sunUp * (1.0 - uStorm * 0.6);
  float disk = smoothstep(0.99955, 0.9998, sd);
  sky += uSunCol * disk * uSunInt * 9.0 * sunUp * (1.0 - uCloud * 0.85);

  float md = max(dot(d, uMoonDir), 0.0);
  sky += vec3(0.55, 0.65, 1.0) * (pow(md, 900.0) * 2.5 + pow(md, 30.0) * 0.06) * uNight * (1.0 - uCloud * 0.9);

  // Stars
  if (up > 0.02) {
    vec2 sp = d.xz / (d.y + 0.25) * 140.0;
    float s1 = step(0.9965, hash(floor(sp)));
    float tw = 0.6 + 0.4 * sin(uTime * 3.0 + hash(floor(sp)) * 40.0);
    sky += vec3(s1 * tw) * uNight * smoothstep(0.02, 0.35, up) * (1.0 - uCloud * 0.9);
  }

  // Clouds (projected plane)
  if (up > 0.005) {
    vec2 cp = d.xz / (up + 0.08) * 0.9 + vec2(uTime * 0.008, uTime * 0.003);
    float n = fbm(cp * 1.1);
    float thr = mix(0.62, 0.36, uCloud);
    float dens = smoothstep(thr, thr + 0.16, n);
    float edge = smoothstep(0.0, 0.25, up);
    vec3 lit = uSunCol * uSunInt * 0.12 * sunUp + vec3(0.09, 0.1, 0.12) * (1.0 - sunUp * 0.5);
    lit = mix(lit, vec3(0.35, 0.37, 0.41), uStorm);
    lit *= 0.7 + 0.6 * (1.0 - smoothstep(0.0, 0.5, n));
    lit += uSunCol * pow(sd, 3.0) * 0.5 * sunUp * (1.0 - uStorm);
    lit += vec3(uFlash * 1.8);
    sky = mix(sky, lit * (uDay * 0.9 + uNight * 0.12 + 0.12), dens * edge * 0.95);
  }
  sky *= 1.0 - uStorm * 0.25;
  sky += vec3(uFlash * 0.55) * (1.0 - up * 0.4);
  gl_FragColor = vec4(sky, 1.0);
}
`;

export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const geo = new THREE.SphereGeometry(7000, 48, 24);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}
