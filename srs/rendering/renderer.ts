// Render pipeline: WebGL2 renderer (WebGPU is not used; see README notes in the HUD) with an
// HDR post-processing chain: bloom, cinematic colour grading, speed motion blur, optional
// depth of field, vignette, film grain and ACES output tone mapping.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import type { Settings } from '../core/settings';
import { resolutionSize } from '../core/settings';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSat: { value: 1.08 },
    uContrast: { value: 1.06 },
    uLift: { value: new THREE.Vector3(0.0, 0.0, 0.01) },
    uGain: { value: new THREE.Vector3(1.0, 0.99, 0.97) },
    uVig: { value: 0.35 },
    uGrain: { value: 0.012 },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uBlur: { value: 0 },
    uWarm: { value: 0.3 },
    uFlash: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uSat; uniform float uContrast; uniform vec3 uLift; uniform vec3 uGain;
    uniform float uVig; uniform float uGrain; uniform float uTime; uniform vec2 uRes; uniform float uBlur; uniform float uWarm;
    varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      vec3 col = vec3(0.0);
      if (uBlur > 0.0005) {
        vec2 dv = (uv - 0.5) * uBlur;
        for (int i = 0; i < 10; i++) {
          float t = float(i) / 9.0;
          col += texture2D(tDiffuse, uv - dv * t).rgb;
        }
        col /= 10.0;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }
      col = (col - 0.18) * uContrast + 0.18;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = col * uGain + uLift;
      col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), uWarm);
      float v = smoothstep(1.05, 0.3, length((uv - 0.5) * vec2(1.0, 0.8)) * 1.3);
      col *= mix(1.0, v, uVig);
      float g = fract(sin(dot(uv * uRes + uTime * 13.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * uGrain;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export interface PipelineFrameInfo {
  speedFactor: number; // 0..1 for motion blur
  focusDistance: number;
  flash: number;
  time: number;
}

export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private bokeh: BokehPass | null = null;
  private output: OutputPass;
  private canvas: HTMLCanvasElement;
  private size = { w: 1, h: 1 };
  private settings: Settings;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  constructor(canvas: HTMLCanvasElement, settings: Settings, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.canvas = canvas;
    this.settings = settings;
    this.scene = scene;
    this.camera = camera;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      logarithmicDepthBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: settings.antialias ? 4 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.6, 0.92);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.applySettings(settings);
    this.resize();
  }

  applySettings(s: Settings): void {
    this.settings = s;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = s.renderScale * (s.quality === 'low' ? 0.9 : 1);
    this.pixelRatio = pr * scale;
    this.renderer.shadowMap.enabled = s.shadows;
    this.bloom.enabled = s.bloom;
    this.bloom.strength = s.quality === 'ultra' ? 0.45 : 0.32;
    if (s.dof && !this.bokeh) {
      this.bokeh = new BokehPass(this.scene, this.camera, { focus: 20, aperture: 0.00012, maxblur: 0.004 });
      this.composer.insertPass(this.bokeh, 2);
    } else if (!s.dof && this.bokeh) {
      this.composer.removePass(this.bokeh);
      this.bokeh.dispose();
      this.bokeh = null;
    }
    const rt = this.composer.renderTarget1 as THREE.WebGLRenderTarget;
    if (rt.samples !== (s.antialias ? 4 : 0)) {
      rt.samples = s.antialias ? 4 : 0;
      rt.dispose();
    }
    this.resize();
  }

  private pixelRatio = 1;

  resize(): void {
    const explicit = resolutionSize(this.settings.resolution);
    const parent = this.canvas.parentElement;
    const cssW = parent ? parent.clientWidth : window.innerWidth;
    const cssH = parent ? parent.clientHeight : window.innerHeight;
    let w = cssW;
    let h = cssH;
    if (explicit) {
      const aspect = explicit.w / explicit.h;
      w = Math.min(cssW, explicit.w);
      h = Math.round(w / aspect);
      if (h > cssH) {
        h = cssH;
        w = Math.round(h * aspect);
      }
    }
    const pr = this.pixelRatio * (explicit ? (explicit.w / Math.max(1, w)) * 0 + 1 : 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)), false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const bw = Math.floor(w * pr);
    const bh = Math.floor(h * pr);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
    this.size = { w: bw, h: bh };
    this.grade.uniforms.uRes.value.set(bw, bh);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  render(info: PipelineFrameInfo, camera: THREE.PerspectiveCamera): void {
    this.camera = camera;
    this.renderPass.camera = camera;
    if (this.bokeh) {
      const u = this.bokeh.uniforms as unknown as Record<string, { value: number }>;
      u.focus.value = info.focusDistance;
    }
    this.grade.uniforms.uTime.value = info.time;
    this.grade.uniforms.uBlur.value = this.settings.motionBlur ? info.speedFactor * 0.035 : 0;
    this.grade.uniforms.uFlash.value = info.flash;
    this.grade.uniforms.uGrain.value = this.settings.quality === 'low' ? 0 : 0.014;
    this.composer.render();
  }

  get canvasSize(): { w: number; h: number } {
    return this.size;
  }

  setQualityFallback(level: number): void {
    // Adaptive fallback: scale down the internal resolution
    this.pixelRatio = Math.max(0.5, this.pixelRatio * (level < 0 ? 0.9 : 1.05));
    this.resize();
  }

  dispose(): void {
    this.composer.dispose();
    this.renderer.dispose();
  }
}
