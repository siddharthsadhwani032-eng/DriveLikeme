// Settings and graphics menu. Every control writes to the persisted settings object, which
// is applied live to the running game where supported.
import { useEffect, useState } from 'react';
import { applyPreset, DEFAULT_SETTINGS, type Quality, type Resolution, type Settings } from '../core/settings';
import { Button, Section, Select, Slider, Toggle } from './Shared';

export function SettingsMenu(props: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onBack: () => void;
  initialTab?: 'graphics' | 'controls';
}) {
  const s = props.settings;
  const set = (patch: Partial<Settings>) => props.onChange({ ...s, ...patch });
  const [tab, setTab] = useState<'graphics' | 'controls'>(props.initialTab ?? 'graphics');
  const [pads, setPads] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      const list = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
      setPads(list.length);
    }, 500);
    return () => clearInterval(id);
  }, []);

  const qualities: Quality[] = ['low', 'medium', 'high', 'ultra'];

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#070a10]/95 p-6 fade-in">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.3em] text-amber-300">Options</div>
          <h2 className="text-3xl font-black tracking-tight">Settings & Graphics</h2>
        </div>
        <div className="flex gap-2">
          <Button small active={tab === 'graphics'} onClick={() => setTab('graphics')}>
            Graphics
          </Button>
          <Button small active={tab === 'controls'} onClick={() => setTab('controls')}>
            Audio & Controls
          </Button>
          <Button small onClick={() => props.onChange({ ...DEFAULT_SETTINGS })}>
            Restore defaults
          </Button>
          <Button onClick={props.onBack}>← Back</Button>
        </div>
      </div>

      <div className="glass min-h-0 flex-1 overflow-y-auto rounded-2xl p-6">
        {tab === 'graphics' && (
          <div className="grid grid-cols-1 gap-x-10 gap-y-2 md:grid-cols-2">
            <div>
              <Section title="Quality preset">
                <div className="grid grid-cols-4 gap-2 py-2">
                  {qualities.map((q) => (
                    <Button key={q} active={s.quality === q} onClick={() => props.onChange(applyPreset(s, q))}>
                      {q.toUpperCase()}
                    </Button>
                  ))}
                </div>
                <p className="pb-2 text-xs text-slate-500">Presets set every option below. Adjust individual options afterwards to customise.</p>
              </Section>
              <Section title="Display">
                <Select<Resolution>
                  label="Resolution"
                  value={s.resolution}
                  onChange={(v) => set({ resolution: v })}
                  options={[
                    { value: 'auto', label: 'Fit window' },
                    { value: '1280x720', label: '1280 × 720' },
                    { value: '1600x900', label: '1600 × 900' },
                    { value: '1920x1080', label: '1920 × 1080' },
                    { value: '2560x1440', label: '2560 × 1440' },
                  ]}
                />
                <Slider label="Render scale" value={s.renderScale} min={0.5} max={1.25} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ renderScale: v })} />
                <Toggle label="Anti-aliasing (MSAA 4×)" value={s.antialias} onChange={(v) => set({ antialias: v })} />
                <Toggle label="Show FPS counter" value={s.showFps} onChange={(v) => set({ showFps: v })} />
                <Toggle label="Adaptive graphics" hint="Lowers render scale automatically when frame rate drops" value={s.adaptive} onChange={(v) => set({ adaptive: v })} />
              </Section>
            </div>
            <div>
              <Section title="Shadows & Lighting">
                <Toggle label="Dynamic shadows" value={s.shadows} onChange={(v) => set({ shadows: v })} />
                <Select<number>
                  label="Shadow map resolution"
                  value={s.shadowRes}
                  onChange={(v) => set({ shadowRes: v as Settings['shadowRes'] })}
                  options={[
                    { value: 512, label: '512' },
                    { value: 1024, label: '1024' },
                    { value: 2048, label: '2048' },
                    { value: 4096, label: '4096' },
                  ]}
                />
                <Toggle label="Bloom" value={s.bloom} onChange={(v) => set({ bloom: v })} />
                <Toggle label="Depth of field" hint="Cinematic focus on the car" value={s.dof} onChange={(v) => set({ dof: v })} />
                <Toggle label="Motion blur" hint="Speed-based radial blur" value={s.motionBlur} onChange={(v) => set({ motionBlur: v })} />
              </Section>
              <Section title="World detail">
                <Slider label="View distance (chunks)" value={s.viewDistance} min={2} max={5} step={1} format={(v) => `${v} · ${(v * 256) / 1000} km`} onChange={(v) => set({ viewDistance: v })} />
                <Slider label="Traffic density" value={s.trafficDensity} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ trafficDensity: v })} />
                <Slider label="Vegetation density" value={s.treeDensity} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ treeDensity: v })} />
                <Toggle label="Grass & animated foliage" value={s.grass} onChange={(v) => set({ grass: v })} />
              </Section>
            </div>
          </div>
        )}
        {tab === 'controls' && (
          <div className="grid grid-cols-1 gap-x-10 md:grid-cols-2">
            <div>
              <Section title="Audio">
                <Slider label="Master volume" value={s.masterVol} min={0} max={1} step={0.02} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ masterVol: v })} />
                <Select<'kmh' | 'mph'>
                  label="Speed units"
                  value={s.units}
                  onChange={(v) => set({ units: v })}
                  options={[
                    { value: 'kmh', label: 'km/h' },
                    { value: 'mph', label: 'mph' },
                  ]}
                />
              </Section>
              <Section title="Camera">
                <Select<Settings['cameraMode']>
                  label="Default camera"
                  value={s.cameraMode}
                  onChange={(v) => set({ cameraMode: v })}
                  options={[
                    { value: 'chase', label: 'Third-person chase' },
                    { value: 'cockpit', label: 'First-person cockpit' },
                    { value: 'hood', label: 'Hood camera' },
                    { value: 'bumper', label: 'Front bumper' },
                    { value: 'cinematic', label: 'Cinematic orbit' },
                  ]}
                />
              </Section>
            </div>
            <div>
              <Section title="Controller">
                <div className="py-2 text-sm text-slate-300">
                  Gamepad status:{' '}
                  <span className={pads > 0 ? 'text-emerald-300' : 'text-slate-500'}>{pads > 0 ? `${pads} connected` : 'not detected — connect and press a button'}</span>
                </div>
                <Slider label="Stick dead zone" value={s.stickDeadzone} min={0} max={0.4} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => set({ stickDeadzone: v })} />
                <Toggle label="Invert steering" value={s.invertSteer} onChange={(v) => set({ invertSteer: v })} />
              </Section>
              <Section title="Keyboard">
                <div className="grid grid-cols-2 gap-y-1 py-2 text-sm text-slate-300">
                  <span>Throttle</span>
                  <span className="text-right text-slate-400">W / ↑</span>
                  <span>Brake / Reverse</span>
                  <span className="text-right text-slate-400">S / ↓</span>
                  <span>Steer</span>
                  <span className="text-right text-slate-400">A D / ← →</span>
                  <span>Handbrake / drift</span>
                  <span className="text-right text-slate-400">Space</span>
                  <span>Camera</span>
                  <span className="text-right text-slate-400">C</span>
                  <span>Indicators L / R</span>
                  <span className="text-right text-slate-400">Q / E</span>
                  <span>Horn</span>
                  <span className="text-right text-slate-400">H</span>
                  <span>Reset / recover</span>
                  <span className="text-right text-slate-400">R</span>
                  <span>World map</span>
                  <span className="text-right text-slate-400">M</span>
                  <span>Pause</span>
                  <span className="text-right text-slate-400">Esc</span>
                </div>
              </Section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
