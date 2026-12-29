// Ocean / lake water: a large camera-following plane with animated normals, Fresnel
// reflection of the sky, sun glints and distance fog.
import * as THREE from 'three';
import { skyUniforms } from './sky';

export function createWater(): { mesh: THREE.Mesh; update: (t: number, camPos: THREE.Vector3, wet: number) => void } {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSunDir: skyUniforms.uSunDir,
      uSunCol: skyUniforms.uSunCol,
      uSunInt: skyUniforms.uSunInt,
      uZenith: skyUniforms.uZenith,
      uHorizon: skyUniforms.uHorizon,
      uNight: skyUniforms.uNight,
      uWet: { value: 0 },
    },
  ]);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunInt;
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uNight; uniform float uWet;
      varying vec3 vW;
      float h(vec2 p){ return sin(p.x*12.9+p.y*4.1)*0.5+sin(p.x*3.7-p.y*9.3)*0.5; }
      vec3 waveN(vec2 p, float t){
        float e = 0.25;
        float a = h(p*0.09 + vec2(t*0.25, t*0.13)) + 0.5*h(p*0.23 - vec2(t*0.4, -t*0.2)) + 0.25*h(p*0.61 + vec2(-t*0.7, t*0.5));
        float b = h((p+vec2(e,0.0))*0.09 + vec2(t*0.25, t*0.13)) + 0.5*h((p+vec2(e,0.0))*0.23 - vec2(t*0.4, -t*0.2)) + 0.25*h((p+vec2(e,0.0))*0.61 + vec2(-t*0.7, t*0.5));
        float c = h((p+vec2(0.0,e))*0.09 + vec2(t*0.25, t*0.13)) + 0.5*h((p+vec2(0.0,e))*0.23 - vec2(t*0.4, -t*0.2)) + 0.25*h((p+vec2(0.0,e))*0.61 + vec2(-t*0.7, t*0.5));
        return normalize(vec3(-(b-a)/e*0.35, 1.0, -(c-a)/e*0.35));
      }
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        vec3 N = waveN(vW.xz, uTime);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, pow(max(R.y, 0.0), 0.5));
        vec3 deep = vec3(0.01, 0.07, 0.11) * (0.4 + 0.6 * (1.0 - uNight));
        vec3 col = mix(deep, sky * 0.9, clamp(fres * 1.3 + 0.12, 0.0, 1.0));
        vec3 Hh = normalize(uSunDir + V);
        float spec = pow(max(dot(N, Hh), 0.0), 420.0);
        col += uSunCol * spec * uSunInt * 1.6;
        col = mix(col, vec3(0.12,0.13,0.14), uWet * 0.15);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  const geo = new THREE.PlaneGeometry(30000, 30000, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.05;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return {
    mesh,
    update: (t, camPos, wet) => {
      uniforms.uTime.value = t;
      uniforms.uWet.value = wet;
      mesh.position.x = camPos.x;
      mesh.position.z = camPos.z;
    },
  };
}
