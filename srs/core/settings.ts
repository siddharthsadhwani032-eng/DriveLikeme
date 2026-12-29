// User settings, graphics presets and persistence.
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Resolution = 'auto' | '1280x720' | '1600x900' | '1920x1080' | '2560x1440';

export interface Settings {
  quality: Quality;
  resolution: Resolution;
  renderScale: number; // 0.5..1.25 (multiplies chosen resolution / device pixel ratio)
  shadows: boolean;
  shadowRes: 512 | 1024 | 2048 | 4096;
  bloom: boolean;
  dof: boolean;
  motionBlur: boolean;
  antialias: boolean;
  viewDistance: number; // chunks radius 2..5
  trafficDensity: number; // 0..1
  treeDensity: number; // 0..1
  grass: boolean;
  adaptive: boolean;
  showFps: boolean;
  units: 'kmh' | 'mph';
  masterVol: number;
  engineVol: number;
  ambienceVol: number;
  car: string;
  cameraMode: 'chase' | 'cockpit' | 'hood' | 'bumper' | 'cinematic';
  stickDeadzone: number;
  invertSteer: boolean;
}

export const PRESETS: Record<Quality, Partial<Settings>> = {
  low: { renderScale: 0.75, shadows: false, shadowRes: 512, bloom: false, dof: false, motionBlur: false, antialias: false, viewDistance: 2, trafficDensity: 0.25, treeDensity: 0.35, grass: false },
  medium: { renderScale: 1.0, shadows: true, shadowRes: 1024, bloom: true, dof: false, motionBlur: false, antialias: true, viewDistance: 3, trafficDensity: 0.5, treeDensity: 0.7, grass: true },
  high: { renderScale: 1.0, shadows: true, shadowRes: 2048, bloom: true, dof: false, motionBlur: true, antialias: true, viewDistance: 4, trafficDensity: 0.75, treeDensity: 0.9, grass: true },
  ultra: { renderScale: 1.25, shadows: true, shadowRes: 4096, bloom: true, dof: true, motionBlur: true, antialias: true, viewDistance: 5, trafficDensity: 1.0, treeDensity: 1.0, grass: true },
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high',
  resolution: 'auto',
  ...(PRESETS.high as Omit<Settings, 'quality' | 'resolution'>),
  adaptive: true,
  showFps: false,
  units: 'kmh',
  masterVol: 0.8,
  engineVol: 0.8,
  ambienceVol: 0.7,
  car: 'raptor',
  cameraMode: 'chase',
  stickDeadzone: 0.12,
  invertSteer: false,
};

const KEY = 'aaa-drive-settings-v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function applyPreset(s: Settings, q: Quality): Settings {
  return { ...s, quality: q, ...(PRESETS[q] as Omit<Settings, 'quality' | 'resolution'>) };
}

export function resolutionSize(r: Resolution): { w: number; h: number } | null {
  if (r === 'auto') return null;
  const [w, h] = r.split('x').map(Number);
  return { w, h };
}
