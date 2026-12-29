// Main menu: Play (checkpoint challenge), Free Roam, Car Selection, World Map, Settings and
// Graphics Settings. Shows the regions of the world and the control summary.
import { CARS } from '../vehicles/carSpecs';
import type { Settings } from '../core/settings';
import { Button } from './Shared';

export function MainMenu(props: {
  settings: Settings;
  waypoint: { name: string } | null;
  onPlay: () => void;
  onFree: () => void;
  onCars: () => void;
  onMap: () => void;
  onSettings: () => void;
  onGraphics: () => void;
}) {
  const car = CARS.find((c) => c.id === props.settings.car) ?? CARS[0];
  const regions = [
    { n: 'Downtown Metro', d: 'Skyscrapers, apartments, signals and parking decks.', c: 'from-slate-500/40' },
    { n: 'Rolling Countryside', d: 'Farms, villages, long highways and petrol stops.', c: 'from-lime-600/30' },
    { n: 'Highland Peaks', d: 'Switchback mountain roads, tunnels and viewpoints.', c: 'from-stone-500/40' },
    { n: 'Greenwood Forest', d: 'Dense pines, lakes and winding forest tracks.', c: 'from-emerald-700/35' },
    { n: 'Pacific Coast', d: 'Sea cliffs, lighthouses, bridges and beaches.', c: 'from-sky-500/35' },
  ];
  return (
    <div className="menu-bg relative flex h-full w-full flex-col overflow-hidden text-slate-100">
      {/* Decorative horizon */}
      <svg className="pointer-events-none absolute bottom-0 left-0 w-full opacity-60" viewBox="0 0 1600 300" preserveAspectRatio="none">
        <path d="M0 260 L120 180 L220 220 L360 120 L480 210 L620 140 L760 230 L900 110 L1040 200 L1180 150 L1300 230 L1440 130 L1600 220 L1600 300 L0 300 Z" fill="#0b0f18" />
        <path d="M0 290 L200 240 L380 270 L560 230 L760 285 L980 245 L1200 280 L1420 240 L1600 280 L1600 300 L0 300 Z" fill="#06080d" />
      </svg>
      <div className="relative z-10 flex flex-1 items-stretch gap-10 px-16 py-12">
        <div className="flex w-[420px] flex-col">
          <div className="mb-10 fade-in">
            <div className="mb-2 text-xs font-bold uppercase tracking-[0.5em] text-amber-300">Open World Driving</div>
            <h1 className="text-[64px] font-black leading-[0.9] tracking-tight drop-shadow-[0_6px_30px_rgba(255,160,40,0.35)]">
              APEX
              <br />
              <span className="bg-gradient-to-r from-amber-300 to-orange-500 bg-clip-text text-transparent">HORIZON</span>
            </h1>
            <p className="mt-4 max-w-sm text-sm leading-6 text-slate-300">
              A 60 km² procedural world of cities, mountains, farmland, forests and coastline. Drive, explore and set your own route.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <MenuBtn primary label="Play" sub="Checkpoint Run — race across the map for points" onClick={props.onPlay} />
            <MenuBtn label="Free Roam" sub="Explore the world at your own pace" onClick={props.onFree} />
            <MenuBtn label="Car Selection" sub={`Current: ${car.name}`} onClick={props.onCars} />
            <MenuBtn label="World Map" sub={props.waypoint ? `Waypoint: ${props.waypoint.name}` : 'Zoom, discover landmarks, set GPS'} onClick={props.onMap} />
            <MenuBtn label="Settings" sub="Controls, audio, units, camera" onClick={props.onSettings} />
            <MenuBtn label="Graphics Settings" sub={`Quality: ${props.settings.quality.toUpperCase()} · ${Math.round(props.settings.renderScale * 100)}% scale`} onClick={props.onGraphics} />
          </div>
          <div className="mt-auto pt-8 text-[11px] leading-5 text-slate-500">
            Rendering: WebGL 2 with HDR sky lighting, bloom, colour grading and physically-based materials. Vehicle physics: Rapier 3D.
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-end gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {regions.map((r) => (
              <div key={r.n} className={`glass rounded-xl bg-gradient-to-br ${r.c} to-transparent p-4 fade-in`}>
                <div className="text-sm font-bold">{r.n}</div>
                <div className="mt-1 text-xs leading-5 text-slate-300">{r.d}</div>
              </div>
            ))}
          </div>
          <div className="glass flex flex-wrap items-center gap-x-8 gap-y-2 rounded-xl px-5 py-4 text-xs text-slate-300">
            <span>
              <span className="text-slate-500">Drive</span> W A S D / Arrows
            </span>
            <span>
              <span className="text-slate-500">Handbrake</span> Space
            </span>
            <span>
              <span className="text-slate-500">Camera</span> C (5 modes)
            </span>
            <span>
              <span className="text-slate-500">Map</span> M
            </span>
            <span>
              <span className="text-slate-500">Pause</span> Esc
            </span>
            <span>
              <span className="text-slate-500">Gamepad</span> supported
            </span>
          </div>
        </div>
      </div>
      <div className="absolute bottom-3 right-5 z-10">
        <Button small onClick={props.onCars}>
          Garage · {car.name}
        </Button>
      </div>
    </div>
  );
}

function MenuBtn(props: { label: string; sub: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`btn group flex items-center justify-between rounded-xl border px-5 py-3.5 text-left ${
        props.primary ? 'border-amber-300/60 bg-gradient-to-r from-amber-400 to-orange-500 text-black shadow-[0_10px_40px_rgba(255,150,30,0.35)]' : 'border-white/10 bg-black/35 hover:border-amber-300/50 hover:bg-black/55'
      }`}
    >
      <span>
        <span className="block text-lg font-extrabold tracking-wide">{props.label}</span>
        <span className={`block text-xs ${props.primary ? 'text-black/70' : 'text-slate-400'}`}>{props.sub}</span>
      </span>
      <span className={`text-xl transition-transform group-hover:translate-x-1 ${props.primary ? 'text-black' : 'text-amber-300'}`}>›</span>
    </button>
  );
}
