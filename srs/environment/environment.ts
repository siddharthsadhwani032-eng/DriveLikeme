// Environment controller: time of day, sun/moon lighting, weather state machine (smooth
// transitions), fog, sky uniforms, lightning and image-based lighting from the sky.
import * as THREE from 'three';
import { createSky, skyUniforms } from './sky';
import { facadeUniforms } from '../world/cityGen';
import { windUniforms } from '../world/vegetation';
import { lerp, smoothstep } from '../world/noise';

export type WeatherId = 'clear' | 'cloudy' | 'lightRain' | 'heavyRain' | 'thunder' | 'fog' | 'overcast';

export interface WeatherDef {
  id: WeatherId;
  label: string;
  icon: string;
  cloud: number;
  rain: number;
  fog: number;
  wet: number;
  storm: number;
  wind: number;
  sunMul: number;
}

export const WEATHER: Record<WeatherId, WeatherDef> = {
  clear: { id: 'clear', label: 'Clear', icon: '☀', cloud: 0.12, rain: 0, fog: 0.05, wet: 0, storm: 0, wind: 0.3, sunMul: 1 },
  cloudy: { id: 'cloudy', label: 'Cloudy', icon: '⛅', cloud: 0.55, rain: 0, fog: 0.12, wet: 0, storm: 0, wind: 0.5, sunMul: 0.7 },
  overcast: { id: 'overcast', label: 'Overcast', icon: '☁', cloud: 0.95, rain: 0, fog: 0.2, wet: 0, storm: 0, wind: 0.6, sunMul: 0.35 },
  lightRain: { id: 'lightRain', label: 'Light Rain', icon: '🌦', cloud: 0.85, rain: 0.4, fog: 0.25, wet: 0.5, storm: 0, wind: 0.7, sunMul: 0.3 },
  heavyRain: { id: 'heavyRain', label: 'Heavy Rain', icon: '🌧', cloud: 1.0, rain: 1.0, fog: 0.35, wet: 1, storm: 0.3, wind: 0.9, sunMul: 0.15 },
  thunder: { id: 'thunder', label: 'Thunderstorm', icon: '⛈', cloud: 1.0, rain: 1.0, fog: 0.45, wet: 1, storm: 1, wind: 1, sunMul: 0.08 },
  fog: { id: 'fog', label: 'Fog', icon: '🌫', cloud: 0.7, rain: 0, fog: 1.0, wet: 0.2, storm: 0, wind: 0.1, sunMul: 0.4 },
};

export interface WeatherState {
  cloud: number;
  rain: number;
  fog: number;
  wet: number;
  storm: number;
  wind: number;
  sunMul: number;
}

export class Environment {
  readonly scene: THREE.Scene;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly ambientFill: THREE.AmbientLight;
  readonly sky: THREE.Object3D;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyScene = new THREE.Scene();
  hours = 10;
  weatherId: WeatherId = 'clear';
  autoWeather = false;
  weather: WeatherState = { ...WEATHER.clear };
  private target: WeatherDef = WEATHER.clear;
  sunDir = new THREE.Vector3(0, 1, 0);
  moonDir = new THREE.Vector3(0, -1, 0);
  lightDir = new THREE.Vector3(0, 1, 0);
  dayness = 1;
  night = 0;
  flash = 0;
  private nextLightning = 8;
  private lightningPending = -1;
  onThunder: ((strength: number) => void) | null = null;
  private envTimer = 0;
  private envDirty = true;
  timeScale = 0; // hours per second (0 = frozen unless auto)
  private fogColorDay = new THREE.Color(0.66, 0.76, 0.88);
  private tmpC = new THREE.Color();

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sky = createSky();
    this.skyScene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -110;
    this.sun.shadow.camera.right = 110;
    this.sun.shadow.camera.top = 110;
    this.sun.shadow.camera.bottom = -110;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 700;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3a3328, 1.0);
    scene.add(this.hemi);
    this.ambientFill = new THREE.AmbientLight(0xffffff, 0.0);
    scene.add(this.ambientFill);
    scene.add(this.sky);
    scene.fog = new THREE.FogExp2(this.fogColorDay.getHex(), 0.0009);
    this.applyTime(0);
    this.applyWeather(0, true);
  }

  setTime(h: number): void {
    this.hours = ((h % 24) + 24) % 24;
    this.envDirty = true;
  }

  setWeather(id: WeatherId): void {
    this.weatherId = id;
    this.target = WEATHER[id];
  }

  /** Sets up the skybox env map (IBL) used for reflections on the car paint and road. */
  private updateEnvironmentMap(renderer: THREE.WebGLRenderer): void {
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(this.skyScene, 0.02, 0.1, 9000, { size: 256 });
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.85 * (0.35 + 0.65 * this.dayness) + 0.2;
    void renderer;
  }

  private applyTime(dt: number): void {
    const theta = ((this.hours - 6) / 24) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    this.sunDir.set(c * 0.92, s, 0.36 * Math.cos(theta * 0.5)).normalize();
    this.moonDir.set(-c * 0.9, -s + 0.1, -0.3).normalize();
    this.dayness = smoothstep(-0.12, 0.18, s);
    this.night = 1 - smoothstep(-0.2, 0.05, s);
    // Golden hour & sunset colour
    const warm = 1 - smoothstep(0.05, 0.4, Math.abs(s - 0.12));
    const sunCol = this.tmpC.setRGB(1.0, lerp(0.92, 0.72, warm), lerp(0.84, 0.46, warm));
    const w = this.weather;
    const sunI = Math.max(0, smoothstep(-0.05, 0.25, s)) * 3.4 * w.sunMul * (1 - 0.35 * w.cloud);
    const moonI = this.night * 0.32 * (1 - 0.6 * w.cloud);
    this.lightDir.copy(s > -0.05 ? this.sunDir : this.moonDir);
    if (s > -0.05) {
      this.sun.position.copy(this.sunDir).multiplyScalar(260);
      this.sun.color.copy(sunCol);
      this.sun.intensity = sunI;
    } else {
      this.sun.position.copy(this.moonDir).multiplyScalar(260);
      this.sun.color.setRGB(0.55, 0.66, 1.0);
      this.sun.intensity = moonI;
    }
    this.sun.castShadow = this.sun.intensity > 0.05;

    const dayZ = new THREE.Color(0.2, 0.42, 0.85);
    const dayH = new THREE.Color(0.66, 0.78, 0.92);
    const nightZ = new THREE.Color(0.01, 0.02, 0.05);
    const nightH = new THREE.Color(0.04, 0.06, 0.1);
    const sunsetH = new THREE.Color(0.95, 0.5, 0.3);
    const zen = dayZ.clone().lerp(nightZ, this.night);
    const hor = dayH.clone().lerp(nightH, this.night).lerp(sunsetH, warm * 0.55 * this.dayness);
    const cover = w.cloud;
    const grey = new THREE.Color(0.5, 0.52, 0.55);
    zen.lerp(grey, cover * 0.55 * (0.4 + this.dayness * 0.6));
    hor.lerp(grey, cover * 0.45);
    if (w.storm > 0) {
      zen.lerp(new THREE.Color(0.12, 0.13, 0.16), w.storm * 0.5);
      hor.lerp(new THREE.Color(0.2, 0.22, 0.25), w.storm * 0.5);
    }
    if (w.fog > 0.3) {
      const fogMix = smoothstep(0.3, 1, w.fog);
      hor.lerp(new THREE.Color(0.62, 0.66, 0.7), fogMix * 0.8);
      zen.lerp(new THREE.Color(0.6, 0.64, 0.68), fogMix * 0.5);
    }

    skyUniforms.uSunDir.value.copy(this.sunDir);
    skyUniforms.uMoonDir.value.copy(this.moonDir);
    skyUniforms.uSunCol.value.copy(sunCol);
    skyUniforms.uSunInt.value = Math.max(0.05, sunI * 0.5 + 0.2);
    skyUniforms.uDay.value = this.dayness;
    skyUniforms.uNight.value = this.night;
    skyUniforms.uCloud.value = w.cloud;
    skyUniforms.uStorm.value = w.storm;
    skyUniforms.uZenith.value.copy(zen);
    skyUniforms.uHorizon.value.copy(hor);
    facadeUniforms.uNight.value = this.night;
    skyUniforms.uTime.value += dt;

    this.hemi.color.copy(new THREE.Color(0.75, 0.87, 1.0).lerp(new THREE.Color(0.18, 0.22, 0.4), this.night));
    this.hemi.groundColor.copy(new THREE.Color(0.32, 0.28, 0.22).lerp(new THREE.Color(0.03, 0.03, 0.04), this.night));
    this.hemi.intensity = lerp(0.2, 1.05, this.dayness) * (1 - 0.25 * w.cloud) + this.flash * 2.0;
    this.hemi.intensity += this.night * 0.1;
    this.ambientFill.intensity = this.flash * 0.6;
    windUniforms.uWind.value = 0.4 + w.wind * 0.8;

    const fogCol = hor.clone();
    (this.scene.fog as THREE.FogExp2).color.copy(fogCol);
    (this.scene.fog as THREE.FogExp2).density = 0.00055 + w.fog * 0.0022 + w.rain * 0.0004 * w.storm;
    void this.fogColorDay;
  }

  private applyWeather(dt: number, instant = false): void {
    const t = this.target;
    const k = instant ? 1 : Math.min(1, dt * 0.35);
    const w = this.weather;
    w.cloud = lerp(w.cloud, t.cloud, k);
    w.rain = lerp(w.rain, t.rain, k);
    w.fog = lerp(w.fog, t.fog, k);
    w.wet = lerp(w.wet, t.wet, k);
    w.storm = lerp(w.storm, t.storm, k);
    w.wind = lerp(w.wind, t.wind, k);
    w.sunMul = lerp(w.sunMul, t.sunMul, k);
  }

  /** Per-frame update. */
  update(dt: number, renderer: THREE.WebGLRenderer, focus: THREE.Vector3, now: number): void {
    if (this.autoWeather) {
      // Slowly cycles weather in auto mode
      this.autoTimer = (this.autoTimer ?? 0) + dt;
      if (this.autoTimer > 120) {
        this.autoTimer = 0;
        const ids = Object.keys(WEATHER) as WeatherId[];
        this.setWeather(ids[Math.floor(Math.random() * ids.length)]);
      }
    }
    if (this.timeScale > 0) {
      this.hours = (this.hours + dt * this.timeScale) % 24;
      this.envDirty = true;
    }
    this.applyWeather(dt);
    // Lightning in thunderstorms
    if (this.weather.storm > 0.5) {
      this.nextLightning -= dt;
      if (this.nextLightning <= 0) {
        this.flash = 1;
        this.lightningPending = now + 0.6 + Math.random() * 2.5;
        this.nextLightning = 5 + Math.random() * 9;
      }
    }
    if (this.lightningPending > 0 && now >= this.lightningPending) {
      this.onThunder?.(0.6 + Math.random() * 0.4);
      this.lightningPending = -1;
    }
    this.flash = Math.max(0, this.flash - dt * 2.4);
    this.applyTime(dt);
    // Sun/moon shadow camera follows the focus point
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.lightDir, 220);
    this.sun.target.updateMatrixWorld();
    this.envTimer -= dt;
    if (this.envDirty || this.envTimer <= 0) {
      this.updateEnvironmentMap(renderer);
      this.envTimer = 2.5;
      this.envDirty = false;
    }
  }

  private autoTimer = 0;

  get rain(): number {
    return this.weather.rain;
  }

  get wetness(): number {
    return this.weather.wet;
  }

  get label(): string {
    return WEATHER[this.weatherId].label;
  }

  dispose(): void {
    this.envRT?.dispose();
    this.pmrem.dispose();
  }
}


