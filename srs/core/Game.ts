// Game orchestrator: owns the renderer, world, physics, vehicle, traffic, environment,
// audio, camera and HUD state. Runs the fixed-step physics loop and the render loop.
import * as THREE from 'three';
import { initRapier, PhysicsWorld, type RapierModule } from '../physics/physics';
import { CARS, carById, type CarSpec } from '../vehicles/carSpecs';
import { buildCarVisual, loadCarGLB, type CarVisual } from '../vehicles/carModel';
import { Vehicle } from '../vehicles/vehicle';
import { TrafficSystem } from '../vehicles/traffic';
import { CameraRig, CAMERA_LABELS, type CameraMode } from '../camera/cameraRig';
import { RenderPipeline } from '../rendering/renderer';
import { Environment, WEATHER, type WeatherId } from '../environment/environment';
import { createWater } from '../environment/water';
import { RainSystem } from '../environment/rain';
import { BirdFlock } from '../environment/birds';
import { AudioEngine } from '../audio/audio';
import { InputManager, type Action } from './input';
import { hudStore } from './store';
import type { Settings } from './settings';
import { ChunkManager } from '../world/chunkManager';
import { getRoadNetwork, type RoadNetwork } from '../world/roadNetwork';
import { heightAt } from '../world/terrain';
import { regionName, regionWeights } from '../world/terrainBase';
import { getMaterials } from '../assets/materials';
import { getPetrolStations, type PetrolStation } from '../world/cityGen';
import { LANDMARKS, NODES, type LandmarkDef } from '../world/worldData';
import { windmillBlades } from '../world/landmarks';
import { CHUNK_SIZE } from '../world/constants';
import { lerp } from '../world/noise';

export type GameMode = 'play' | 'free';

export interface NavRoute {
  pts: { x: number; z: number; y: number }[];
  cum: number[];
  name: string;
  x: number;
  z: number;
}

export interface Checkpoint {
  x: number;
  z: number;
  name: string;
  beam: THREE.Mesh;
  ring: THREE.Mesh;
}

export interface Callbacks {
  onAction: (a: Action) => void;
  onProgress: (text: string, pct: number) => void;
}

export class Game {
  readonly canvas: HTMLCanvasElement;
  settings: Settings;
  mode: GameMode;
  private R!: RapierModule;
  private pw!: PhysicsWorld;
  private scene = new THREE.Scene();
  private camRig: CameraRig;
  private pipeline!: RenderPipeline;
  private env!: Environment;
  private water!: ReturnType<typeof createWater>;
  private rain!: RainSystem;
  private birds!: BirdFlock;
  private chunks!: ChunkManager;
  private traffic!: TrafficSystem;
  readonly audio = new AudioEngine();
  private input = new InputManager();
  private net: RoadNetwork;
  private carSpec: CarSpec;
  private visual: CarVisual | null = null;
  private vehicle: Vehicle | null = null;
  private headlights: THREE.SpotLight[] = [];
  private headTargets: THREE.Object3D[] = [];
  private carGLBLoaded = false;
  private running = false;
  private paused = false;
  private mapOpen = false;
  private rafId = 0;
  private last = 0;
  private simTime = 0;
  private hudTimer = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 60;
  private adaptiveTimer = 0;
  private adaptLevel = 0;
  private stopFor = 0;
  private indicator = 0; // -1 left, 1 right, 0 off
  private indicatorBlink = 0;
  private prevInd = { q: false, e: false };
  private discovered = new Set<string>();
  private pumpNear = false;
  private refuelNotice = 0;
  private splashCooldown = 0;

  // Gameplay state
  private checkpoint: Checkpoint | null = null;
  private score = 0;
  private checkpointsDone = 0;
  private challengeTime = 0;
  route: NavRoute | null = null;
  waypoint: { x: number; z: number; name: string } | null = null;
  private routeIdx = 0;
  private stations: PetrolStation[] = getPetrolStations();
  private cb: Callbacks;
  private lastPos = new THREE.Vector3();
  private mapImg: HTMLCanvasElement | null = null;
  private roadLines: { type: string; pts: Float32Array }[] | null = null;

  private constructor(canvas: HTMLCanvasElement, settings: Settings, mode: GameMode, cb: Callbacks) {
    this.canvas = canvas;
    this.settings = settings;
    this.mode = mode;
    this.cb = cb;
    this.carSpec = carById(settings.car);
    this.net = getRoadNetwork();
    this.camRig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    this.camRig.setMode(settings.cameraMode);
  }

  /** Creates and initialises the whole game (renderer, physics, world around spawn). */
  static async create(canvas: HTMLCanvasElement, settings: Settings, mode: GameMode, cb: Callbacks): Promise<Game> {
    const g = new Game(canvas, settings, mode, cb);
    await g.init();
    return g;
  }

  private async init(): Promise<void> {
    this.cb.onProgress('Initialising physics', 0.05);
    this.R = await initRapier();
    this.pw = new PhysicsWorld(this.R);

    this.cb.onProgress('Creating renderer', 0.1);
    this.scene.background = null;
    this.pipeline = new RenderPipeline(this.canvas, this.settings, this.scene, this.camRig.camera);
    this.env = new Environment(this.scene, this.pipeline.renderer);
    this.env.setTime(10);
    this.env.setWeather('clear');
    this.env.onThunder = (s) => this.audio.thunder(s);
    this.water = createWater();
    this.scene.add(this.water.mesh);
    this.rain = new RainSystem();
    this.rain.addTo(this.scene);
    this.birds = new BirdFlock();
    this.scene.add(this.birds.mesh);

    this.cb.onProgress('Streaming world', 0.15);
    this.chunks = new ChunkManager(this.scene, this.pw, {
      viewRadius: this.settings.viewDistance,
      treeDensity: this.settings.treeDensity,
      grass: this.settings.grass,
    });
    const spawn = this.spawnPoint();
    await this.chunks.preload(spawn.x, spawn.z, 1, (p) => this.cb.onProgress('Generating terrain, roads and cities', 0.15 + p * 0.6));

    this.cb.onProgress('Spawning traffic', 0.8);
    this.traffic = new TrafficSystem(this.scene, this.net, this.pw);
    this.traffic.setCount(this.trafficCount(), new THREE.Vector3(spawn.x, 0, spawn.z));

    this.cb.onProgress('Building vehicle', 0.9);
    await this.setCarInternal(this.settings.car, spawn);

    this.input.attach();
    this.input.deadzone = this.settings.stickDeadzone;
    this.input.invertSteer = this.settings.invertSteer;
    this.input.onAction((a) => this.handleAction(a));
    this.audio.setVolume(this.settings.masterVol);
    this.cb.onProgress('Ready', 1);
    this.applySettings(this.settings);
    this.onResize = () => {
      this.pipeline.resize();
      this.camRig.camera.aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      this.camRig.camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', this.onResize);
  }

  private onResize: () => void = () => {};

  private trafficCount(): number {
    return Math.round(46 * this.settings.trafficDensity);
  }

  spawnPoint(): { x: number; z: number; yaw: number } {
    return { x: 40, z: 0, yaw: -Math.PI / 2 };
  }

  private async setCarInternal(id: string, at?: { x: number; z: number; yaw: number }): Promise<void> {
    const spec = carById(id);
    const spawn = at ?? this.currentPose();
    if (this.vehicle) {
      this.pw.removeBody(this.vehicle.body);
    }
    if (this.visual) {
      this.scene.remove(this.visual.root);
    }
    this.carSpec = spec;
    const visual = buildCarVisual(spec);
    this.scene.add(visual.root);
    this.visual = visual;
    this.carGLBLoaded = false;
    // Headlights (spot lights visible at night)
    this.headlights.forEach((l) => this.scene.remove(l));
    this.headlights = [];
    this.headTargets = [];
    for (const hp of visual.headlightPos) {
      const spot = new THREE.SpotLight(0xfff1d6, 0, 120, 0.55, 0.45, 1.4);
      spot.position.copy(hp);
      const tgt = new THREE.Object3D();
      tgt.position.set(hp.x * 0.4, hp.y - 0.6, -40);
      visual.root.add(spot, tgt);
      spot.target = tgt;
      this.headlights.push(spot);
      this.headTargets.push(tgt);
    }
    const y = heightAt(spawn.x, spawn.z) + 0.85;
    const pos = new THREE.Vector3(spawn.x, y, spawn.z);
    this.vehicle = new Vehicle(this.R, this.pw, spec, visual, pos, spawn.yaw);
    this.vehicle.wetness = this.env?.wetness ?? 0;
    this.camRig.snap();
    // Optional GLB replacement (public/models/<id>.glb)
    loadCarGLB(id).then((glb) => {
      if (!glb || !this.visual || this.visual !== visual) return;
      const box = new THREE.Box3().setFromObject(glb);
      const size = box.getSize(new THREE.Vector3());
      const s = spec.length / Math.max(0.1, size.z);
      glb.scale.setScalar(s);
      glb.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(glb);
      glb.position.y -= b2.min.y - 0.3;
      glb.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).castShadow = true;
          (o as THREE.Mesh).receiveShadow = true;
        }
      });
      visual.body.visible = false;
      visual.root.add(glb);
      this.carGLBLoaded = true;
      this.notify(`Loaded model: ${spec.name} (GLB)`);
    });
    hudStore.set({ carName: spec.name });
  }

  private currentPose(): { x: number; z: number; yaw: number } {
    if (!this.vehicle) return this.spawnPoint();
    const p = this.vehicle.position;
    return { x: p.x, z: p.z, yaw: 0 };
  }

  async setCar(id: string): Promise<void> {
    this.settings = { ...this.settings, car: id };
    const p = this.vehicle?.position ?? new THREE.Vector3(40, 1, 0);
    const q = this.vehicle?.rotation ?? new THREE.Quaternion();
    const yaw = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
    await this.setCarInternal(id, { x: p.x, z: p.z, yaw });
    this.notify(`Vehicle: ${carById(id).name}`);
  }

  applySettings(s: Settings): void {
    const prevR = this.settings.viewDistance;
    this.settings = s;
    this.pipeline.applySettings(s);
    this.env.sun.castShadow = s.shadows;
    this.env.sun.shadow.mapSize.set(s.shadowRes, s.shadowRes);
    if (this.env.sun.shadow.map) {
      this.env.sun.shadow.map.dispose();
      this.env.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.pipeline.renderer.shadowMap.enabled = s.shadows;
    this.chunks.setSettings({ viewRadius: s.viewDistance, treeDensity: s.treeDensity, grass: s.grass });
    if (prevR !== s.viewDistance) this.chunks.update(this.lastPos.x, this.lastPos.z, 0);
    this.traffic.setCount(this.trafficCount(), this.vehicle?.position ?? new THREE.Vector3());
    this.audio.setVolume(s.masterVol);
    this.input.deadzone = s.stickDeadzone;
    this.input.invertSteer = s.invertSteer;
    this.camRig.setMode(s.cameraMode);
    hudStore.set({ qualityLabel: s.quality.toUpperCase() });
  }

  setWeather(id: WeatherId | 'auto'): void {
    if (id === 'auto') {
      this.env.autoWeather = true;
      return;
    }
    this.env.autoWeather = false;
    this.env.setWeather(id);
    this.notify(`Weather: ${WEATHER[id].label}`);
  }

  setTimeOfDay(h: number): void {
    this.env.setTime(h);
  }

  setTimeScale(s: number): void {
    this.env.timeScale = s;
  }

  get timeOfDay(): number {
    return this.env.hours;
  }

  get weatherId(): WeatherId {
    return this.env.weatherId;
  }

  get carSpecCurrent(): CarSpec {
    return this.carSpec;
  }

  get cameraMode(): CameraMode {
    return this.camRig.mode;
  }

  setCameraMode(m: CameraMode): void {
    this.camRig.setMode(m);
    this.settings = { ...this.settings, cameraMode: m };
  }

  get isPaused(): boolean {
    return this.paused;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.audio.setVolume(p ? 0 : this.settings.masterVol);
    hudStore.set({ paused: p });
  }

  setMapOpen(open: boolean): void {
    this.mapOpen = open;
    this.setPaused(open || this.paused);
  }

  notify(text: string): void {
    hudStore.set({ notice: text, noticeId: hudStore.get().noticeId + 1 });
  }

  // -------------------------------------------------------------------------
  // Navigation & gameplay
  setWaypoint(x: number, z: number, name: string): void {
    this.waypoint = { x, z, name };
    this.computeRoute();
    this.notify(`GPS set: ${name}`);
  }

  clearWaypoint(): void {
    this.waypoint = null;
    this.route = null;
    hudStore.set({ navDistance: -1, navName: '', navTurn: '' });
  }

  private computeRoute(): void {
    if (!this.waypoint || !this.vehicle) return;
    const p = this.vehicle.position;
    const from = this.net.nearestNode(p.x, p.z);
    const to = this.net.nearestNode(this.waypoint.x, this.waypoint.z);
    let pts = this.net.route(from.id, to.id);
    if (!pts) pts = [];
    // Prepend current position & append exact target
    const full = [{ x: p.x, z: p.z, y: 0 }, ...pts, { x: this.waypoint.x, z: this.waypoint.z, y: 0 }];
    const cum: number[] = [0];
    for (let i = 1; i < full.length; i++) cum.push(cum[i - 1] + Math.hypot(full[i].x - full[i - 1].x, full[i].z - full[i - 1].z));
    this.route = { pts: full, cum, name: this.waypoint.name, x: this.waypoint.x, z: this.waypoint.z };
    this.routeIdx = 1;
  }

  /** Free-roam / play helpers for the map. */
  get routePoints(): { x: number; z: number }[] {
    return this.route ? this.route.pts : [];
  }

  private startChallenge(): void {
    this.score = 0;
    this.checkpointsDone = 0;
    this.challengeTime = 0;
    this.nextCheckpoint(true);
  }

  private nextCheckpoint(first = false): void {
    if (!this.vehicle) return;
    const p = this.vehicle.position;
    const nodes = NODES.filter((n) => n.kind !== 'landmark');
    let pick = nodes[0];
    for (let t = 0; t < 60; t++) {
      const n = nodes[Math.floor(Math.random() * nodes.length)];
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d > 380 && d < 1100) {
        pick = n;
        break;
      }
    }
    if (this.checkpoint) {
      this.scene.remove(this.checkpoint.beam, this.checkpoint.ring);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 160, 16, 1, true), getMaterials().checkpoint);
    beam.position.set(pick.x, heightAt(pick.x, pick.z) + 80, pick.z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(14, 0.8, 8, 40), getMaterials().checkpoint);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(pick.x, heightAt(pick.x, pick.z) + 1.2, pick.z);
    this.scene.add(beam, ring);
    this.checkpoint = { x: pick.x, z: pick.z, name: pick.name, beam, ring };
    this.waypoint = { x: pick.x, z: pick.z, name: `Checkpoint: ${pick.name}` };
    this.computeRoute();
    if (!first) this.notify(`Checkpoint ${this.checkpointsDone + 1} — head to ${pick.name}`);
    else this.notify(`Checkpoint Run started — drive to ${pick.name}`);
  }

  // -------------------------------------------------------------------------
  private handleAction(a: Action): void {
    if (a === 'camera') {
      const m = this.camRig.cycle();
      this.settings = { ...this.settings, cameraMode: m };
      hudStore.set({ cameraLabel: CAMERA_LABELS[m] });
    } else if (a === 'reset') {
      this.resetCar();
    } else if (a === 'horn') {
      /* horn is held; handled in loop */
    }
    this.cb.onAction(a);
  }

  resetCar(): void {
    if (!this.vehicle) return;
    const p = this.vehicle.position;
    const near = this.net.nearest(p.x, p.z, 80);
    let x = p.x;
    let z = p.z;
    let yaw = 0;
    if (near) {
      x = near.sample.x;
      z = near.sample.z;
      yaw = Math.atan2(-near.sample.tx, -near.sample.tz);
    }
    const y = heightAt(x, z) + 1.2;
    this.vehicle.reset(new THREE.Vector3(x, y, z), yaw);
    this.notify('Vehicle reset');
  }

  refuelNow(amount: number): void {
    this.vehicle?.repairFuel(amount);
  }

  // -------------------------------------------------------------------------
  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    if (this.mode === 'play') this.startChallenge();
    this.audio.start();
    this.loop();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.onResize);
    this.input.detach();
    this.audio.setVolume(0);
    this.chunks.dispose();
    this.pipeline.dispose();
    this.env.dispose();
    this.traffic.dispose();
    this.canvas.style.width = '';
  }

  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.frame(dt, now / 1000);
  };

  private frame(dt: number, t: number): void {
    // FPS
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsFrames = 0;
      this.fpsAcc = 0;
      this.adaptive();
    }

    this.input.pollPad();
    const paused = this.paused || this.mapOpen;
    if (!paused && this.vehicle) {
      const drive = this.input.drive();
      this.simTime += dt;
      this.env.update(dt, this.pipeline.renderer, this.vehicle.position, this.simTime);
      this.vehicle.wetness = this.env.wetness;
      this.pw.step(dt, (fdt) => {
        if (!this.vehicle) return;
        this.vehicle.fixedUpdate(drive, fdt);
      });
      if (this.vehicle.flipped && this.input.isDown('KeyR')) this.resetCar();
      this.stopFor = Math.max(0, this.stopFor - dt);
    } else {
      this.env.update(0, this.pipeline.renderer, this.vehicle?.position ?? new THREE.Vector3(), this.simTime);
    }
    if (!this.vehicle) return;

    this.vehicle.syncVisual(dt);
    const pos = this.vehicle.position;
    this.lastPos.copy(pos);

    // Indicators (Q / E)
    const q = this.input.isDown('KeyQ');
    const e = this.input.isDown('KeyE');
    if (q && !this.prevInd.q) this.indicator = this.indicator === -1 ? 0 : -1;
    if (e && !this.prevInd.e) this.indicator = this.indicator === 1 ? 0 : 1;
    this.prevInd = { q, e };
    this.indicatorBlink += dt;
    const on = Math.floor(this.indicatorBlink * 2.6) % 2 === 0;
    const vis = this.visual!;
    const litL = this.indicator === -1 && on;
    const litR = this.indicator === 1 && on;
    vis.indicatorMats.left.forEach((m) => (m.emissiveIntensity = litL ? 3 : 0));
    vis.indicatorMats.right.forEach((m) => (m.emissiveIntensity = litR ? 3 : 0));

    // Chunk streaming (time-budgeted)
    this.chunks.update(pos.x, pos.z, paused ? 2 : 7);
    this.traffic.update(dt, pos, this.env.hours);
    this.water.update(this.simTime, pos, this.env.wetness);
    this.birds.update(this.simTime, pos, 1 - this.env.weather.storm - this.env.weather.rain * 0.8 - (1 - this.env.dayness));
    this.rain.update(dt, this.camRig.camera.position, this.env.rain * 1.0, this.env.weather.wind);

    // Night lighting and road wetness
    const night = this.env.night;
    const mats = getMaterials();
    mats.streetLamp.emissiveIntensity = night * 2.6 + 0.02;
    mats.lampOn.emissiveIntensity = night * 2.0;
    mats.road.roughness = lerp(0.84, 0.16, this.env.wetness * 0.9);
    mats.road.color.setScalar(lerp(1, 0.55, this.env.wetness * 0.8));
    mats.marking.roughness = lerp(0.5, 0.2, this.env.wetness);
    mats.terrain.roughness = lerp(0.93, 0.6, this.env.wetness * 0.6);
    this.headlights.forEach((l) => {
      l.intensity = night > 0.25 ? 90 * night + this.env.rain * 40 : 0;
    });
    vis.headMats[0].emissiveIntensity = 0.15 + night * 2.5;
    windmillBlades.forEach((h) => (h.rotation.z += dt * 0.9));
    this.checkpointAnim(t);

    // Splashes from tyres on wet road
    this.splashCooldown -= dt;
    if (this.env.wetness > 0.2 && this.splashCooldown <= 0 && this.vehicle.lastSpeedKmh > 15) {
      for (const cp of this.vehicle.wheelContactPoints) {
        if (Math.random() < 0.35 * this.env.wetness) this.rain.splash(cp.p, Math.min(1, this.vehicle.lastSpeedKmh / 90));
      }
      this.splashCooldown = 0.04;
    }

    // Camera
    const origin = vis.root.position;
    this.env.sky.position.copy(this.camRig.camera.position);
    this.camRig.update(dt, {
      position: origin,
      quaternion: vis.root.quaternion,
      speedKmh: this.vehicle.lastSpeedKmh,
      visual: vis,
      impact: this.vehicle.impactEvent,
    });
    this.env.sun.target.updateMatrixWorld();

    // Audio
    if (this.audio.started) {
      const slip = this.vehicle.slipAmount;
      this.audio.update({
        rpm: this.vehicle.engineRpm,
        throttle: this.input.drive().throttle,
        speedKmh: this.vehicle.lastSpeedKmh,
        slip,
        rain: this.env.rain,
        wind: this.env.weather.wind,
        storm: this.env.weather.storm,
        day: this.env.dayness,
        countryside: regionWeights(pos.x, pos.z).countryside,
        horn: this.input.horn,
        braking: this.input.drive().brake,
        engineOn: this.vehicle.fuel > 0,
      });
      if (this.vehicle.impactEvent > 0.5 && this.stopFor <= 0) {
        this.audio.impact(this.vehicle.impactEvent);
        this.stopFor = 0.4;
      }
    }

    // Render
    if (!paused || true) {
      this.pipeline.render(
        {
          speedFactor: Math.min(1, this.vehicle.lastSpeedKmh / 180),
          focusDistance: this.camRig.focusDistance,
          flash: this.env.flash,
          time: this.simTime,
        },
        this.camRig.camera,
      );
    }

    // Gameplay logic
    if (!paused) this.updateGameplay(dt, pos);

    // HUD
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.pushHud(pos);
    }
  }

  private checkpointAnim(t: number): void {
    if (!this.checkpoint) return;
    this.checkpoint.ring.rotation.z = t * 0.8;
    const s = 1 + Math.sin(t * 3) * 0.04;
    this.checkpoint.beam.scale.set(s, 1, s);
  }

  private updateGameplay(dt: number, pos: THREE.Vector3): void {
    // Landmark discovery
    for (const l of LANDMARKS) {
      if (this.discovered.has(l.id)) continue;
      if (Math.hypot(l.x - pos.x, l.z - pos.z) < 70) {
        this.discovered.add(l.id);
        this.score += 250;
        this.notify(`Discovered: ${l.name}`);
      }
    }
    // Refuelling at petrol stations
    this.pumpNear = false;
    for (const st of this.stations) {
      for (const pump of st.pumps) {
        const d = Math.hypot(pump.x - pos.x, pump.z - pos.z);
        if (d < 9) {
          this.pumpNear = true;
          if (this.vehicle && this.vehicle.speedKmh < 5 && this.vehicle.fuel < this.carSpec.fuelCapacity - 0.1) {
            this.vehicle.repairFuel(12 * dt);
            this.refuelNotice -= dt;
            if (this.refuelNotice <= 0) {
              this.notify('Refuelling…');
              this.refuelNotice = 2;
            }
          }
        }
      }
    }
    // Checkpoint progress
    if (this.mode === 'play' && this.checkpoint) {
      this.challengeTime += dt;
      const d = Math.hypot(this.checkpoint.x - pos.x, this.checkpoint.z - pos.z);
      if (d < 22) {
        this.checkpointsDone++;
        this.score += 500 + Math.round((this.vehicle?.lastSpeedKmh ?? 0) * 2);
        this.notify(`Checkpoint reached! +${500 + Math.round((this.vehicle?.lastSpeedKmh ?? 0) * 2)}`);
        this.nextCheckpoint();
      }
    }
    // Route progress
    if (this.route) {
      const pts = this.route.pts;
      while (this.routeIdx < pts.length - 1 && Math.hypot(pts[this.routeIdx].x - pos.x, pts[this.routeIdx].z - pos.z) < 14) this.routeIdx++;
      const dest = Math.hypot(this.route.x - pos.x, this.route.z - pos.z);
      if (dest < 18) {
        this.notify(`Arrived at ${this.route.name.replace('Checkpoint: ', '')}`);
        if (this.mode === 'free') this.clearWaypoint();
        else this.route = null;
      }
    }
  }

  /** Remaining route distance and wrong-way detection. */
  private routeInfo(pos: THREE.Vector3): { dist: number; wrongWay: boolean } {
    if (!this.route) return { dist: -1, wrongWay: false };
    const r = this.route;
    const i = Math.min(this.routeIdx, r.pts.length - 1);
    const p = r.pts[i];
    const remain = Math.hypot(p.x - pos.x, p.z - pos.z) + (r.cum[r.cum.length - 1] - r.cum[i]);
    let wrong = false;
    if (i < r.pts.length - 1 && this.vehicle) {
      const nx = r.pts[i + 1].x - p.x;
      const nz = r.pts[i + 1].z - p.z;
      const fwd = this.vehicle.wheelForwardVector;
      const dot = (fwd.x * nx + fwd.z * nz) / Math.max(1e-3, Math.hypot(nx, nz));
      wrong = dot < -0.4 && this.vehicle.lastSpeedKmh > 15;
    }
    return { dist: remain, wrongWay: wrong };
  }

  private pushHud(pos: THREE.Vector3): void {
    const v = this.vehicle!;
    const hours = this.env.hours;
    const hh = Math.floor(hours);
    const mm = Math.floor((hours - hh) * 60);
    const ri = this.routeInfo(pos);
    const fwd = v.wheelForwardVector;
    const heading = Math.atan2(-fwd.x, -fwd.z);
    const gearLabel = v.reverse ? 'R' : v.lastSpeedKmh < 0.5 && v.throttle < 0.02 ? 'N' : String(v.gear);
    hudStore.set({
      speedKmh: v.lastSpeedKmh,
      rpm: v.engineRpm,
      gear: gearLabel,
      fuel: v.fuel / this.carSpec.fuelCapacity,
      damage: v.damage,
      carName: this.carSpec.name,
      timeText: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
      hours,
      weatherIcon: WEATHER[this.env.weatherId].icon,
      weatherLabel: WEATHER[this.env.weatherId].label,
      regionName: regionName(pos.x, pos.z),
      cameraLabel: CAMERA_LABELS[this.camRig.mode],
      fps: Math.round(this.fps),
      x: pos.x,
      z: pos.z,
      heading,
      navDistance: ri.dist,
      navName: this.route ? this.route.name.replace('Checkpoint: ', '') : '',
      navTurn: '',
      mode: this.mode,
      score: this.score,
      checkpointTime: this.challengeTime,
      checkpointsDone: this.checkpointsDone,
      nearPump: this.pumpNear,
      flipped: v.flipped,
      drifting: v.drifting,
      wrongWay: ri.wrongWay,
      paused: this.paused,
      loaded: true,
      gamepad: this.input.padConnected,
      rain: this.env.rain,
      redline: this.carSpec.redlineRpm,
      qualityLabel: this.settings.quality.toUpperCase(),
    });
  }

  private adaptive(): void {
    if (!this.settings.adaptive) return;
    this.adaptiveTimer += 0.5;
    if (this.adaptiveTimer < 3) return;
    this.adaptiveTimer = 0;
    if (this.fps < 40 && this.adaptLevel > -4) {
      this.adaptLevel--;
      this.pipeline.setQualityFallback(-1);
    } else if (this.fps > 58 && this.adaptLevel < 0) {
      this.adaptLevel++;
      this.pipeline.setQualityFallback(1);
    }
  }

  // -------------------------------------------------------------------------
  /** Data for the map/minimap: decimated road polylines by type. */
  getRoadLines(): { type: string; pts: Float32Array }[] {
    if (this.roadLines) return this.roadLines;
    this.roadLines = this.net.edges.map((e) => {
      const step = 3;
      const n = Math.ceil(e.samples.length / step) + 1;
      const arr = new Float32Array(n * 2);
      let k = 0;
      for (let i = 0; i < e.samples.length; i += step) {
        arr[k++] = e.samples[i].x;
        arr[k++] = e.samples[i].z;
      }
      const last = e.samples[e.samples.length - 1];
      arr[k++] = last.x;
      arr[k++] = last.z;
      return { type: e.type, pts: arr.subarray(0, k) };
    });
    return this.roadLines;
  }

  getMapImage(): HTMLCanvasElement {
    if (this.mapImg) return this.mapImg;
    const N = 200;
    const cv = document.createElement('canvas');
    cv.width = N;
    cv.height = N;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    const ext = 4300;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = -ext + (i / (N - 1)) * ext * 2;
        const z = -ext + (j / (N - 1)) * ext * 2;
        const h = heightAt(x, z);
        const w = regionWeights(x, z);
        let r: number;
        let g: number;
        let b: number;
        if (h < 0) {
          const d = Math.min(1, -h / 20);
          r = lerp(40, 14, d);
          g = lerp(96, 52, d);
          b = lerp(140, 110, d);
        } else if (w.city > 0.4) {
          r = 150;
          g = 150;
          b = 152;
        } else if (h > 260) {
          r = lerp(150, 235, Math.min(1, (h - 260) / 200));
          g = lerp(140, 235, Math.min(1, (h - 260) / 200));
          b = lerp(120, 240, Math.min(1, (h - 260) / 200));
        } else if (w.coast < 0.5 && h < 4) {
          r = 205;
          g = 186;
          b = 130;
        } else if (w.mountain > 0.4) {
          r = 118;
          g = 114;
          b = 100;
        } else if (w.forest > 0.4) {
          r = 46;
          g = 92;
          b = 46;
        } else {
          const sh = 0.85 + Math.min(0.25, h / 120);
          r = 110 * sh;
          g = 150 * sh;
          b = 70 * sh;
        }
        const o = (j * N + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapImg = cv;
    return cv;
  }

  get landmarks(): LandmarkDef[] {
    return LANDMARKS;
  }

  isDiscovered(id: string): boolean {
    return this.discovered.has(id);
  }

  get petrolStations(): PetrolStation[] {
    return this.stations;
  }

  get nodes(): typeof NODES {
    return NODES;
  }

  get network(): RoadNetwork {
    return this.net;
  }

  get playerPosition(): { x: number; z: number; heading: number } {
    if (!this.vehicle) return { x: 0, z: 0, heading: 0 };
    const p = this.vehicle.position;
    const f = this.vehicle.wheelForwardVector;
    return { x: p.x, z: p.z, heading: Math.atan2(-f.x, -f.z) };
  }

  get worldExtent(): number {
    return CHUNK_SIZE;
  }

  get carList(): CarSpec[] {
    return CARS;
  }

  get fpsValue(): number {
    return this.fps;
  }

  get glbLoaded(): boolean {
    return this.carGLBLoaded;
  }

  get rapier(): RapierModule {
    return this.R;
  }

  get weatherDefs(): typeof WEATHER {
    return WEATHER;
  }

  get grounded(): boolean {
    return (this.vehicle?.wheelsOnGround ?? 0) > 0;
  }

  get currentHours(): number {
    return this.env.hours;
  }

  get vehicleSpeed(): number {
    return this.vehicle?.lastSpeedKmh ?? 0;
  }

  get regionLabel(): string {
    return regionName(this.lastPos.x, this.lastPos.z);
  }

  get chunkCount(): number {
    return this.chunks.loadedCount;
  }
}
