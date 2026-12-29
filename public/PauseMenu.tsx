// In-game pause menu with navigation, vehicle, camera, environment (time & weather) controls.
import { useState } from 'react';
import { WEATHER, type WeatherId } from '../environment/environment';
import { CAMERA_LABELS, type CameraMode } from '../camera/cameraRig';
import { Button, Section, Slider, Toggle } from './Shared';

export interface PauseProps {
  camLabel: string;
  timeOfDay: number;
  weather: WeatherId;
  timeFlowing: boolean;
  autoWeather: boolean;
  onResume: () => void;
  onMap: () => void;
  onCars: () => void;
  onSettings: () => void;
  onGraphics: () => void;
  onCamera: (m: CameraMode) => void;
  onReset: () => void;
  onClearGps: () => void;
  onQuit: () => void;
  onTime: (h: number) => void;
  onWeather: (w: WeatherId | 'auto') => void;
  onTimeFlow: (on: boolean) => void;
  hasWaypoint: boolean;
}

export function PauseMenu(p: PauseProps) {
  const [sub, setSub] = useState<'main' | 'env' | 'camera'>('main');
  const weathers = Object.keys(WEATHER) as WeatherId[];
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm fade-in">
      <div className="glass w-[460px] rounded-2xl p-6">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-amber-300">Paused</div>
            <div className="text-2xl font-black">Apex Horizon</div>
          </div>
          {sub !== 'main' && <Button small onClick={() => setSub('main')}>← Menu</Button>}
        </div>

        {sub === 'main' && (
          <div className="flex flex-col gap-2">
            <Button primary onClick={p.onResume}>
              Resume
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={p.onMap}>World Map</Button>
              <Button onClick={p.onCars}>Change Car</Button>
              <Button onClick={() => setSub('camera')}>Camera · {p.camLabel}</Button>
              <Button onClick={() => setSub('env')}>Time & Weather</Button>
              <Button onClick={p.onSettings}>Settings</Button>
              <Button onClick={p.onGraphics}>Graphics</Button>
              <Button onClick={p.onReset}>Reset Vehicle (R)</Button>
              <Button onClick={p.onClearGps} disabled={!p.hasWaypoint}>
                Clear GPS
              </Button>
            </div>
            <Button onClick={p.onQuit}>Quit to Main Menu</Button>
          </div>
        )}

        {sub === 'camera' && (
          <div className="flex flex-col gap-2">
            {(Object.keys(CAMERA_LABELS) as CameraMode[]).map((m) => (
              <Button key={m} active={p.camLabel === CAMERA_LABELS[m]} onClick={() => p.onCamera(m)}>
                {CAMERA_LABELS[m]} camera
              </Button>
            ))}
            <p className="mt-2 text-xs text-slate-400">Press C during play to cycle through all five camera modes.</p>
          </div>
        )}

        {sub === 'env' && (
          <div>
            <Section title="Time of day">
              <Slider label={`Time: ${formatHour(p.timeOfDay)}`} value={p.timeOfDay} min={0} max={24} step={0.1} format={(v) => formatHour(v)} onChange={p.onTime} />
              <div className="grid grid-cols-4 gap-2 py-2">
                {[
                  ['Sunrise', 6.5],
                  ['Noon', 12],
                  ['Golden', 18.2],
                  ['Night', 23],
                ].map(([l, h]) => (
                  <Button key={l as string} small onClick={() => p.onTime(h as number)}>
                    {l as string}
                  </Button>
                ))}
              </div>
              <Toggle label="Time flows" hint="Advance the clock (about 2 min per in-game hour)" value={p.timeFlowing} onChange={p.onTimeFlow} />
            </Section>
            <Section title="Weather">
              <div className="grid grid-cols-2 gap-2 py-2">
                <Button active={p.autoWeather} onClick={() => p.onWeather('auto')}>
                  Auto (cycling)
                </Button>
                {weathers.map((w) => (
                  <Button key={w} active={!p.autoWeather && p.weather === w} onClick={() => p.onWeather(w)}>
                    {WEATHER[w].icon} {WEATHER[w].label}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-slate-400">Weather transitions smoothly. Rain makes the road wet, reduces grip and adds tyre spray.</p>
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

export function formatHour(h: number): string {
  const hh = Math.floor(h) % 24;
  const mm = Math.floor((h - Math.floor(h)) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
