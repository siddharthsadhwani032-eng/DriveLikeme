// Raycast-suspension vehicle on Rapier. Each wheel: spring/damper suspension via downward
// raycast, Pacejka-style longitudinal and lateral tyre forces with a friction ellipse,
// wheel spin dynamics, engine torque curve, automatic gearbox, reverse, brakes,
// handbrake drift, aerodynamic drag, yaw damping, collision damage and fuel use.
import * as THREE from 'three';
import type { RapierModule, RBody, PhysicsWorld } from '../physics/physics';
import { FIXED_DT, yawQuat } from '../physics/physics';
import type { CarSpec } from './carSpecs';
import type { CarVisual } from './carModel';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. 1 (left)
  handbrake: boolean;
}

interface WheelState {
  localX: number;
  localZ: number;
  front: boolean;
  left: boolean;
  omega: number; // rad/s
  spin: number; // visual rotation
  susLen: number;
  prevComp: number;
  onGround: boolean;
  contact: THREE.Vector3;
  normal: THREE.Vector3;
  steer: number;
  slip: number; // combined slip magnitude for audio/visual
  latSlip: number;
  surfaceMu: number;
}

const CONN_Y = -0.15;
const WHEEL_I = 1.6;
const MAX_TRAVEL = 0.22;
const AIR_DENSITY = 1.2;

function pac(B: number, C: number, D: number, E: number, x: number): number {
  return D * Math.sin(C * Math.atan(B * x - E * (B * x - Math.atan(B * x))));
}

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _wf = new THREE.Vector3();
const _wr = new THREE.Vector3();
const _vc = new THREE.Vector3();
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();

export class Vehicle {
  readonly spec: CarSpec;
  readonly visual: CarVisual;
  readonly body: RBody;
  readonly colliders: unknown[] = [];
  private R: RapierModule;
  private pw: PhysicsWorld;
  private wheels: WheelState[] = [];
  private groundOff: number;
  private restLen: number;
  throttle = 0;
  private steerVal = 0;
  gear = 1; // 1..n forward, -1 reverse
  reverse = false;
  engineRpm = 900;
  private shiftCooldown = 0;
  fuel: number;
  damage = 0;
  distance = 0;
  private prevHVel = new THREE.Vector2();
  private lastDamageAt = 0;
  private time = 0;
  wetness = 0;
  flipped = false;
  brakeLights = false;
  impactFlash = 0;
  /** Set by game code when the car collides with traffic/terrain (for audio/camera). */
  impactEvent = 0;
  wheelContacts = 0;
  driftAmount = 0;
  forwardSpeed = 0;
  lastSpeedKmh = 0;

  constructor(R: RapierModule, pw: PhysicsWorld, spec: CarSpec, visual: CarVisual, pos: THREE.Vector3, yaw: number) {
    this.R = R;
    this.pw = pw;
    this.spec = spec;
    this.visual = visual;
    this.restLen = 0.3;
    this.groundOff = CONN_Y - this.restLen - spec.wheelRadius;
    this.fuel = spec.fuelCapacity * 0.85;

    const hx = spec.width * 0.47;
    const hz = spec.length * 0.48;
    const hy = 0.5;
    const body = pw.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(yawQuat(yaw))
        .setCcdEnabled(true),
    );
    body.setLinearDamping(0.02);
    body.setAngularDamping(0.25);
    const col = pw.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setMass(spec.mass).setFriction(0.5).setRestitution(0.05), body);
    this.colliders.push(col);
    this.body = body;

    const wheelPos: [number, number, boolean, boolean][] = [
      [-spec.track / 2, -spec.wheelbase / 2, true, true],
      [spec.track / 2, -spec.wheelbase / 2, true, false],
      [-spec.track / 2, spec.wheelbase / 2, false, true],
      [spec.track / 2, spec.wheelbase / 2, false, false],
    ];
    this.wheels = wheelPos.map(([x, z, front, left]) => ({
      localX: x,
      localZ: z,
      front,
      left,
      omega: 0,
      spin: 0,
      susLen: this.restLen,
      prevComp: 0,
      onGround: false,
      contact: v3(),
      normal: v3(0, 1, 0),
      steer: 0,
      slip: 0,
      latSlip: 0,
      surfaceMu: 1,
    }));
  }

  get position(): THREE.Vector3 {
    const t = this.body.translation();
    return v3(t.x, t.y, t.z);
  }

  get rotation(): THREE.Quaternion {
    const r = this.body.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  get velocity(): THREE.Vector3 {
    const v = this.body.linvel();
    return v3(v.x, v.y, v.z);
  }

  get speedKmh(): number {
    return this.lastSpeedKmh;
  }

  /** Teleport the car (used for spawn, reset and flip-recovery). */
  reset(pos: THREE.Vector3, yaw: number): void {
    this.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    this.body.setRotation(yawQuat(yaw), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.wheels) {
      w.omega = 0;
      w.susLen = this.restLen;
      w.prevComp = 0;
    }
    this.throttle = 0;
    this.steerVal = 0;
    this.damage = Math.max(0, this.damage);
    this.engineRpm = this.spec.idleRpm;
  }

  private surfaceMuFor(): number {
    return 1 - 0.28 * this.wetness;
  }

  /** One fixed physics step (dt = FIXED_DT). */
  fixedUpdate(input: DriveInput, dt = FIXED_DT): void {
    this.time += dt;
    const spec = this.spec;
    const rot = this.body.rotation();
    _q.set(rot.x, rot.y, rot.z, rot.w);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    _right.set(1, 0, 0).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    const tr = this.body.translation();
    const lv = this.body.linvel();
    const av = this.body.angvel();
    const vel = v3(lv.x, lv.y, lv.z);
    const omegaV = v3(av.x, av.y, av.z);
    const bodyPos = v3(tr.x, tr.y, tr.z);
    const fwdSpeed = vel.dot(_fwd);
    this.forwardSpeed = fwdSpeed;
    const speed = vel.length();
    this.lastSpeedKmh = speed * 3.6;

    // Input smoothing
    const tThrottle = input.throttle;
    this.throttle += (tThrottle - this.throttle) * Math.min(1, dt * 7);
    const steerTarget = input.steer;
    const sRate = Math.abs(steerTarget) > Math.abs(this.steerVal) ? 5.5 : 9;
    this.steerVal += (steerTarget - this.steerVal) * Math.min(1, dt * sRate);
    const speedFactor = Math.min(1, speed / 35);
    const maxSteer = spec.steerMax * (1 - 0.55 * speedFactor);

    // Gearbox: reverse logic
    if (!this.reverse && input.brake > 0.2 && fwdSpeed < 1.5 && input.throttle < 0.05) {
      if (fwdSpeed < 0.6) this.reverse = true;
    }
    if (this.reverse && input.throttle > 0.2 && fwdSpeed > -1.5) this.reverse = false;
    if (this.reverse && fwdSpeed < -1 && input.throttle > 0.05 && input.brake < 0.05) {
      /* keep reverse */
    }
    this.shiftCooldown -= dt;
    const ratios = spec.gearRatios;
    let ratio = ratios[this.gear - 1] ?? ratios[0];
    if (this.reverse) ratio = spec.reverseRatio;
    const totalRatio = ratio * spec.finalDrive;

    // Wheel-based RPM
    const driven = this.wheels.filter((w) => (spec.drivetrain === 'AWD' ? true : spec.drivetrain === 'RWD' ? !w.front : w.front));
    const avgOmega = driven.reduce((s, w) => s + Math.abs(w.omega), 0) / driven.length;
    const wheelRpm = (avgOmega * totalRatio * 60) / (2 * Math.PI);
    const clutchRpm = spec.idleRpm + this.throttle * (spec.redlineRpm * 0.55) * (1 - speedFactor);
    this.engineRpm = Math.min(spec.redlineRpm + 300, Math.max(spec.idleRpm, wheelRpm, clutchRpm));

    if (!this.reverse && this.shiftCooldown <= 0) {
      if (this.engineRpm > spec.redlineRpm * 0.93 && this.gear < ratios.length) {
        this.gear++;
        this.shiftCooldown = 0.45;
      } else if (this.engineRpm < spec.peakTorqueRpm * 0.62 && this.gear > 1 && this.throttle < 0.85) {
        this.gear--;
        this.shiftCooldown = 0.4;
      }
    }

    // Engine torque (Nm at crankshaft)
    const rpm = this.engineRpm;
    let curve: number;
    if (rpm < spec.peakTorqueRpm) curve = 0.55 + 0.45 * ((rpm - spec.idleRpm) / Math.max(1, spec.peakTorqueRpm - spec.idleRpm));
    else curve = 1 - 0.38 * ((rpm - spec.peakTorqueRpm) / Math.max(1, spec.redlineRpm - spec.peakTorqueRpm));
    curve = Math.max(0.2, Math.min(1, curve));
    if (rpm > spec.redlineRpm) curve *= 0.05;
    let engineTorque = spec.peakTorque * curve * (1 - 0.5 * this.damage);
    const powerLimit = (spec.powerKw * 1000) / Math.max(200, (rpm * 2 * Math.PI) / 60);
    engineTorque = Math.min(engineTorque, powerLimit);
    const driveTorqueTotal = engineTorque * totalRatio * 0.92 * this.throttle * (this.reverse ? -1 : 1);
    const hasFuel = this.fuel > 0;
    const driveTorque = hasFuel ? driveTorqueTotal : 0;
    const brakeTorqueBase = spec.brakeForce * input.brake;
    const engineBrake = this.throttle < 0.02 ? -40 * (speed < 1 ? 0 : 1) : 0;

    // Fuel
    this.fuel = Math.max(0, this.fuel - ((0.4 + this.throttle * 9) * dt) / 3600);
    this.distance += speed * dt;

    // Suspension & tyre forces
    this.wheelContacts = 0;
    let driftSum = 0;
    const down = { x: -_up.x, y: -_up.y, z: -_up.z };
    const maxToi = this.restLen + spec.wheelRadius + MAX_TRAVEL;
    for (const w of this.wheels) {
      const origin = _r
        .set(w.localX, CONN_Y, w.localZ)
        .applyQuaternion(_q)
        .add(bodyPos);
      const ray = new this.R.Ray({ x: origin.x, y: origin.y, z: origin.z }, down);
      const hit = this.pw.world.castRayAndGetNormal(ray, maxToi, true, undefined, undefined, undefined, this.body);
      w.onGround = false;
      if (!hit) {
        w.susLen += (this.restLen - w.susLen) * Math.min(1, dt * 8);
        w.prevComp = 0;
        // Free-wheel: spin toward road speed slowly while airborne
        w.omega += (-w.omega * 0.2) * dt;
        continue;
      }
      const toi = hit.timeOfImpact;
      const susLen = Math.max(0.02, toi - spec.wheelRadius);
      const comp = Math.min(MAX_TRAVEL, Math.max(-0.02, this.restLen - susLen));
      w.susLen = susLen;
      w.onGround = true;
      this.wheelContacts++;
      const n = hit.normal ? v3(hit.normal.x, hit.normal.y, hit.normal.z) : v3(0, 1, 0);
      w.normal.copy(n);
      const contact = v3(origin.x + down.x * toi, origin.y + down.y * toi, origin.z + down.z * toi);
      w.contact.copy(contact);
      const compVel = (comp - w.prevComp) / dt;
      w.prevComp = comp;
      const fz = Math.max(0, (spec.suspStiffness * comp + spec.suspDamping * compVel) / 1);
      const suspForce = n.clone().multiplyScalar(fz);
      this.body.addForceAtPoint(suspForce, contact, true);

      // Contact-patch velocity
      _r.copy(contact).sub(bodyPos);
      _vc.set(
        vel.x + (omegaV.y * _r.z - omegaV.z * _r.y),
        vel.y + (omegaV.z * _r.x - omegaV.x * _r.z),
        vel.z + (omegaV.x * _r.y - omegaV.y * _r.x),
      );

      // Wheel frame (steering on front wheels)
      w.steer = w.front ? this.steerVal * maxSteer : 0;
      const sd = Math.sin(w.steer);
      const cd = Math.cos(w.steer);
      _wf.copy(_fwd).multiplyScalar(cd).addScaledVector(_right, -sd);
      _wr.copy(_right).multiplyScalar(cd).addScaledVector(_fwd, sd);
      // Project into ground plane
      _wf.addScaledVector(n, -_wf.dot(n)).normalize();
      _wr.addScaledVector(n, -_wr.dot(n)).normalize();
      const vx = _vc.dot(_wf);
      const vy = _vc.dot(_wr);
      const r = spec.wheelRadius;

      // Brakes & handbrake
      let brakeT = 0;
      const frontBias = w.front ? 0.62 : 0.38;
      brakeT += brakeTorqueBase * frontBias;
      const handbrakeOn = input.handbrake && !w.front;
      if (handbrakeOn) brakeT += spec.brakeForce * 0.85;

      // Slip ratio & lateral slip angle
      const denom = Math.max(1.2, Math.abs(vx));
      const kappa = Math.max(-1, Math.min(1, (w.omega * r - vx) / denom));
      const alpha = Math.atan2(vy, denom);
      const mu = spec.grip * this.surfaceMuFor() * (handbrakeOn ? 0.62 : 1);
      const frontLat = w.front ? 1.0 : 0.96;
      const px = pac(10, 1.65, 1, 0.97, kappa);
      const py = pac(8.5, 1.35, 1, -0.9, alpha) * frontLat;
      const mag = Math.hypot(px, py);
      const scale = mag > 1 ? 1 / mag : 1;
      const Fmax = mu * fz;
      let fx = Fmax * px * scale;
      let fy = -Fmax * py * scale;
      // Rolling resistance
      fx -= Math.sign(vx) * 0.015 * fz;
      // Drive / brake torques on the wheel
      let tDrive = 0;
      if (driven.includes(w)) tDrive = driveTorque / driven.length;
      let tBrake = brakeT * Math.sign(-w.omega || 0);
      if (Math.abs(w.omega) < 0.5) tBrake = -Math.sign(vx) * Math.min(brakeT, Math.abs(vx) * WHEEL_I / dt) * 0;
      const lossBrake = Math.min(Math.abs(brakeT), Math.abs(w.omega) * WHEEL_I / dt) * Math.sign(w.omega);
      const netT = tDrive - lossBrake + engineBrake * (driven.includes(w) ? 1 / driven.length : 0) - fx * r;
      w.omega += (netT / WHEEL_I) * dt;
      void tBrake;
      w.spin += w.omega * dt;
      w.slip = Math.min(1, Math.abs(kappa) * 0.6 + Math.abs(alpha) * 1.2);
      w.latSlip = Math.abs(alpha);
      w.surfaceMu = mu;

      if (speed < 0.6 && Math.abs(w.omega) < 0.2 && !this.reverse && input.brake < 0.05 && this.throttle < 0.05) {
        w.omega = 0;
      }
      const force = _wf.clone().multiplyScalar(fx).addScaledVector(_wr, fy);
      // Anti-creep: small damping on wheel-plane motion
      this.body.addForceAtPoint(force, contact, true);
      if (Math.abs(alpha) > 0.12 && w.onGround) driftSum += Math.abs(alpha);
    }
    this.driftAmount = Math.min(1, driftSum / 2);

    // Aerodynamic drag
    if (speed > 0.1) {
      const drag = (0.5 * AIR_DENSITY * spec.dragCoef * speed * speed);
      this.body.addForce({ x: -vel.x / speed * drag, y: 0, z: -vel.z / speed * drag }, true);
    }
    // Yaw stability damping (reduced while drifting with handbrake)
    const yawDamp = input.handbrake ? 900 : 2200;
    this.body.addTorque({ x: 0, y: -omegaV.y * yawDamp * (speed > 2 ? 1 : 0.3), z: 0 }, true);
    // Steering assist at low speed to prevent unrealistic spin on flat ground
    // Collision damage: horizontal velocity change in a single substep
    const hv = new THREE.Vector2(vel.x, vel.z);
    const dv = hv.distanceTo(this.prevHVel);
    if (this.time - this.lastDamageAt > 0.2 && dv > 4.5 && speed > 4) {
      this.damage = Math.min(1, this.damage + (dv - 4.5) * 0.012);
      this.impactEvent = Math.min(1, dv / 15);
      this.lastDamageAt = this.time;
    }
    this.prevHVel.copy(hv);
    this.impactEvent *= 0.9;

    // Upside-down detection
    this.flipped = _up.y < 0.25 && speed < 4;
    this.brakeLights = input.brake > 0.05 || (this.forwardSpeed > 1 && input.handbrake);
    this.impactFlash *= 0.92;
    this.wetness = this.wetness; // updated by game (weather)
    this.time += 0;
    this.steerVal = this.steerVal;
    // Keep yaw consistent to avoid numerical drift in the body
    void driftSum;
    void fwdSpeed;
  }

  /** Update visual transforms (called once per render frame after physics). */
  syncVisual(dt: number): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const off = new THREE.Vector3(0, this.groundOff, 0).applyQuaternion(q);
    this.visual.root.position.set(t.x + off.x, t.y + off.y, t.z + off.z);
    this.visual.root.quaternion.copy(q);
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const wh = this.visual.wheels[i];
      const y = CONN_Y - w.susLen - this.groundOff;
      wh.pivot.position.set(w.localX, y, w.localZ);
      wh.pivot.rotation.y = w.steer;
      wh.spin.rotation.x = w.spin;
    }
    void dt;
    this.visual.brakeMat.emissiveIntensity = this.brakeLights ? 2.8 : 0.25;
  }

  /** Current rear-wheel slip, 0..1, used for tyre squeal audio. */
  get slipAmount(): number {
    let s = 0;
    for (const w of this.wheels) if (w.onGround) s = Math.max(s, w.latSlip * 2.2 + Math.abs(w.slip) * 0.6);
    return Math.min(1, s);
  }

  get wheelContactPoints(): { p: THREE.Vector3; wet: boolean; speed: number }[] {
    return this.wheels
      .filter((w) => w.onGround)
      .map((w) => ({ p: w.contact.clone(), wet: this.wetness > 0.2, speed: Math.abs(this.forwardSpeed) }));
  }

  get wheelsOnGround(): number {
    return this.wheelContacts;
  }

  get drifting(): boolean {
    return this.driftAmount > 0.2 && this.lastSpeedKmh > 25;
  }

  repairFuel(amount: number): void {
    this.fuel = Math.min(this.spec.fuelCapacity, this.fuel + amount);
  }

  /** Visual update of wheels that are unused in GLB mode. */
  _forceSleepWake(): void {
    this.body.wakeUp();
  }

  get wheelForwardVector(): THREE.Vector3 {
    return _f.set(0, 0, -1).applyQuaternion(this.rotation);
  }
}

export { v3 };
