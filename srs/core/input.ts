// Keyboard + Gamepad input. Produces a normalised drive input and one-shot action events.
import type { DriveInput } from '../vehicles/vehicle';

export type Action = 'camera' | 'pause' | 'reset' | 'horn' | 'map' | 'refuel';

export class InputManager {
  private down = new Set<string>();
  private listeners = new Set<(a: Action) => void>();
  private prevPad: boolean[] = [];
  private steerKeys = { left: 0, right: 0 };
  deadzone = 0.12;
  invertSteer = false;
  padConnected = false;
  private keyActions: Record<string, Action> = {
    KeyC: 'camera',
    Escape: 'pause',
    KeyP: 'pause',
    KeyR: 'reset',
    KeyH: 'horn',
    KeyM: 'map',
  };
  private boundDown = (e: KeyboardEvent) => this.onKey(e, true);
  private boundUp = (e: KeyboardEvent) => this.onKey(e, false);
  private boundBlur = () => this.down.clear();
  private boundPad = () => {
    this.padConnected = true;
  };

  attach(): void {
    window.addEventListener('keydown', this.boundDown);
    window.addEventListener('keyup', this.boundUp);
    window.addEventListener('blur', this.boundBlur);
    window.addEventListener('gamepadconnected', this.boundPad);
  }

  detach(): void {
    window.removeEventListener('keydown', this.boundDown);
    window.removeEventListener('keyup', this.boundUp);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('gamepadconnected', this.boundPad);
    this.listeners.clear();
  }

  onAction(fn: (a: Action) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(a: Action): void {
    this.listeners.forEach((l) => l(a));
  }

  private onKey(e: KeyboardEvent, isDown: boolean): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (isDown) {
      if (!this.down.has(e.code)) {
        const a = this.keyActions[e.code];
        if (a) this.emit(a);
      }
      this.down.add(e.code);
    } else {
      this.down.delete(e.code);
    }
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** Normalised drive input from keyboard and first connected gamepad. */
  drive(): DriveInput {
    const k = (c: string[]) => c.some((x) => this.down.has(x));
    let throttle = k(['KeyW', 'ArrowUp']) ? 1 : 0;
    let brake = k(['KeyS', 'ArrowDown']) ? 1 : 0;
    let steer = (k(['KeyA', 'ArrowLeft']) ? 1 : 0) - (k(['KeyD', 'ArrowRight']) ? 1 : 0);
    let handbrake = k(['Space']);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let padActive = false;
    for (const p of pads) {
      if (!p) continue;
      padActive = true;
      const ax = p.axes[0] ?? 0;
      const dz = this.deadzone;
      const sx = Math.abs(ax) < dz ? 0 : (ax - Math.sign(ax) * dz) / (1 - dz);
      if (Math.abs(sx) > Math.abs(steer)) steer = -sx;
      const rt = p.buttons[7]?.value ?? 0;
      const lt = p.buttons[6]?.value ?? 0;
      if (rt > 0.02) throttle = Math.max(throttle, rt);
      if (lt > 0.02) brake = Math.max(brake, lt);
      if (p.buttons[0]?.pressed) handbrake = true;
      break;
    }
    this.padConnected = padActive;
    if (this.invertSteer) steer = -steer;
    return { throttle, brake, steer: Math.max(-1, Math.min(1, steer)), handbrake };
  }

  /** Call once per frame to emit gamepad button presses as actions. */
  pollPad(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads.find((x) => x);
    if (!p) return;
    const map: [number, Action][] = [
      [1, 'camera'],
      [9, 'pause'],
      [3, 'reset'],
      [4, 'horn'],
      [8, 'map'],
    ];
    const cur = p.buttons.map((b) => b.pressed);
    for (const [idx, action] of map) {
      if (cur[idx] && !this.prevPad[idx]) this.emit(action);
    }
    this.prevPad = cur;
    void this.steerKeys;
  }

  get horn(): boolean {
    if (this.down.has('KeyH')) return true;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads.find((x) => x);
    return !!p?.buttons[4]?.pressed;
  }
}
