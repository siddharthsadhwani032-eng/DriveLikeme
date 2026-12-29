// Minimal observable store used to push game state (HUD values, notices) into React.
import { useSyncExternalStore } from 'react';

export interface HudState {
  speedKmh: number;
  rpm: number;
  gear: string;
  fuel: number; // 0..1
  damage: number; // 0..1
  carName: string;
  timeText: string;
  hours: number;
  weatherIcon: string;
  weatherLabel: string;
  regionName: string;
  cameraLabel: string;
  fps: number;
  x: number;
  z: number;
  heading: number; // radians (yaw of car)
  navDistance: number; // metres, -1 = none
  navName: string;
  navTurn: string;
  mode: 'play' | 'free' | 'none';
  score: number;
  checkpointTime: number;
  checkpointsDone: number;
  nearPump: boolean;
  flipped: boolean;
  drifting: boolean;
  wrongWay: boolean;
  notice: string;
  noticeId: number;
  paused: boolean;
  loaded: boolean;
  loadingText: string;
  loadingPct: number;
  qualityLabel: string;
  gamepad: boolean;
  rain: number;
  redline: number;
}

export const INITIAL_HUD: HudState = {
  rain: 0,
  redline: 7400,
  speedKmh: 0,
  rpm: 900,
  gear: 'N',
  fuel: 1,
  damage: 0,
  carName: '',
  timeText: '10:00',
  hours: 10,
  weatherIcon: '☀',
  weatherLabel: 'Clear',
  regionName: '',
  cameraLabel: 'Chase',
  fps: 0,
  x: 0,
  z: 0,
  heading: 0,
  navDistance: -1,
  navName: '',
  navTurn: '',
  mode: 'none',
  score: 0,
  checkpointTime: 0,
  checkpointsDone: 0,
  nearPump: false,
  flipped: false,
  drifting: false,
  wrongWay: false,
  notice: '',
  noticeId: 0,
  paused: false,
  loaded: false,
  loadingText: '',
  loadingPct: 0,
  qualityLabel: '',
  gamepad: false,
};

class Store<T> {
  private state: T;
  private listeners = new Set<() => void>();
  constructor(init: T) {
    this.state = init;
  }
  get = (): T => this.state;
  set(patch: Partial<T>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export const hudStore = new Store<HudState>(INITIAL_HUD);

export function useHud(): HudState {
  return useSyncExternalStore(hudStore.subscribe, hudStore.get, hudStore.get);
}
