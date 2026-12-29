// In-game HUD: speedometer, RPM arc, gear, fuel, damage, minimap & GPS, time/weather,
// notices, checkpoint score and the cockpit windshield rain overlay.
import { useEffect, useRef } from 'react';
import { useHud, hudStore } from '../core/store';
import { getRoadLines, getMapImage } from '../world/mapData';
import { LANDMARKS } from '../world/worldData';
import { getPetrolStations } from '../world/cityGen';
import type { Settings } from '../core/settings';

const ROAD_STYLE: Record<string, [string, number]> = {
  highway: ['#ffd27a', 3.2],
  city: ['#e7eaf0', 2.2],
  country: ['#cbbf9a', 1.8],
  mountain: ['#f0a878', 2.0],
  forest: ['#a8d69a', 1.8],
  coast: ['#9fe2ff', 1.8],
};

export function Minimap(props: { route: { x: number; z: number }[]; waypoint: { x: number; z: number } | null; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const S = props.size;
    cv.width = S * dpr;
    cv.height = S * dpr;
    const ctx = cv.getContext('2d')!;
    const map = getMapImage();
    const lines = getRoadLines();
    const mpp = 2.6; // metres per CSS pixel
    const draw = () => {
      const h = hudStore.get();
      const px = h.x;
      const pz = h.z;
      const heading = h.heading;
      // Rotate so that the car's forward points up on the screen.
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);
      const theta = -Math.PI / 2 - Math.atan2(fz, fx);
      const c = S / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, S, S);
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, c - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0a0f16';
      ctx.fillRect(0, 0, S, S);
      ctx.translate(c, c);
      ctx.rotate(theta);
      const ext = 4300;
      ctx.drawImage(map, (-ext - px) / mpp, (-ext - pz) / mpp, (ext * 2) / mpp, (ext * 2) / mpp);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const l of lines) {
        const [col, w] = ROAD_STYLE[l.type] ?? ['#ddd', 2];
        ctx.strokeStyle = col;
        ctx.lineWidth = w * 0.8;
        ctx.beginPath();
        const p = l.pts;
        for (let i = 0; i < p.length; i += 2) {
          const x = (p[i] - px) / mpp;
          const y = (p[i + 1] - pz) / mpp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // Route
      if (props.route.length > 1) {
        ctx.strokeStyle = 'rgba(63,208,255,0.95)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        props.route.forEach((p, i) => {
          const x = (p.x - px) / mpp;
          const y = (p.z - pz) / mpp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      // Petrol & landmarks
      ctx.fillStyle = '#4ade80';
      for (const st of getPetrolStations()) {
        if (Math.hypot(st.x - px, st.z - pz) > 900) continue;
        ctx.beginPath();
        ctx.arc((st.x - px) / mpp, (st.z - pz) / mpp, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffe066';
      for (const l of LANDMARKS) {
        if (Math.hypot(l.x - px, l.z - pz) > 900) continue;
        ctx.beginPath();
        ctx.arc((l.x - px) / mpp, (l.z - pz) / mpp, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Overlay ring + north marker
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, c - 1, 0, Math.PI * 2);
      ctx.stroke();
      // North arrow (rotated with the map)
      const nAng = theta + Math.PI / 2 + Math.PI / 2; // screen direction of world -Z (north)
      const nx = c + Math.cos(nAng - Math.PI / 2) * (c - 12);
      const ny = c + Math.sin(nAng - Math.PI / 2) * (c - 12);
      ctx.fillStyle = '#ff5a5a';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', nx, ny);

      // Waypoint marker (clamped to ring)
      if (props.waypoint) {
        let wx = (props.waypoint.x - px) / mpp;
        let wy = (props.waypoint.z - pz) / mpp;
        const r = Math.hypot(wx, wy);
        const lim = c - 14;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const rx = wx * cosT - wy * sinT;
        const ry = wx * sinT + wy * cosT;
        let sx = rx;
        let sy = ry;
        if (r > lim) {
          sx = (rx / r) * lim;
          sy = (ry / r) * lim;
        }
        ctx.fillStyle = '#3fd0ff';
        ctx.beginPath();
        ctx.arc(c + sx, c + sy, 5, 0, Math.PI * 2);
        ctx.fill();
        wx = 0;
        wy = 0;
      }
      // Player arrow
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0b0d10';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c, c - 8);
      ctx.lineTo(c + 6, c + 7);
      ctx.lineTo(c, c + 3.5);
      ctx.lineTo(c - 6, c + 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    draw();
    const id = setInterval(draw, 120);
    return () => clearInterval(id);
  }, [props.route, props.waypoint, props.size]);
  return <canvas ref={ref} style={{ width: props.size, height: props.size }} className="rounded-full" />;
}

function Gauge({ rpm, redline, max }: { rpm: number; redline: number; max: number }) {
  const frac = Math.min(1, rpm / max);
  const r = 88;
  const cx = 110;
  const cy = 110;
  const start = (135 * Math.PI) / 180;
  const sweep = (270 * Math.PI) / 180;
  const arc = (f: number, rad: number) => {
    const a = start + sweep * f;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad] as const;
  };
  const [x0, y0] = arc(0, r);
  const [x1, y1] = arc(1, r);
  const [xf, yf] = arc(frac, r);
  const [xr, yr] = arc(redline / max, r);
  const large = frac > 0.5 ? 1 : 0;
  const bg = `M ${x0} ${y0} A ${r} ${r} 0 1 1 ${x1} ${y1}`;
  const fg = `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${xf} ${yf}`;
  const ticks = [];
  for (let i = 0; i <= 8; i++) {
    const f = i / 8;
    const [tx0, ty0] = arc(f, r - 4);
    const [tx1, ty1] = arc(f, r - 12);
    ticks.push(<line key={i} x1={tx0} y1={ty0} x2={tx1} y2={ty1} stroke="rgba(255,255,255,0.5)" strokeWidth={i % 2 ? 1 : 2} />);
  }
  return (
    <svg viewBox="0 0 220 180" className="w-[260px]">
      <path d={bg} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={10} strokeLinecap="round" />
      <path d={`M ${xr} ${yr} A ${r} ${r} 0 0 1 ${x1} ${y1}`} fill="none" stroke="rgba(255,60,60,0.55)" strokeWidth={10} strokeLinecap="round" />
      <path d={fg} fill="none" stroke={frac > redline / max ? '#ff4d4d' : 'url(#rpmGrad)'} strokeWidth={10} strokeLinecap="round" />
      <defs>
        <linearGradient id="rpmGrad" x1="0" x2="1">
          <stop offset="0%" stopColor="#3fd0ff" />
          <stop offset="70%" stopColor="#ffb020" />
          <stop offset="100%" stopColor="#ff5a3c" />
        </linearGradient>
      </defs>
      {ticks}
      {Array.from({ length: 9 }).map((_, i) => {
        const [tx, ty] = arc(i / 8, r - 24);
        return (
          <text key={i} x={tx} y={ty} fill="rgba(255,255,255,0.6)" fontSize="11" textAnchor="middle" dominantBaseline="middle">
            {i}
          </text>
        );
      })}
      <text x={cx} y={cy + 30} fill="rgba(255,255,255,0.55)" fontSize="11" textAnchor="middle" letterSpacing="2">
        RPM x1000
      </text>
    </svg>
  );
}

function CarDamage({ damage }: { damage: number }) {
  const pct = Math.round(damage * 100);
  const col = damage < 0.2 ? '#3ddc84' : damage < 0.6 ? '#ffb020' : '#ff4d4d';
  return (
    <div className="hud-panel flex items-center gap-3 rounded-xl px-3 py-2">
      <svg viewBox="0 0 60 30" className="h-8 w-16">
        <rect x="6" y="8" width="48" height="14" rx="5" fill="none" stroke={col} strokeWidth="2" />
        <rect x="16" y="3" width="26" height="8" rx="3" fill="none" stroke={col} strokeWidth="2" />
        <circle cx="16" cy="24" r="3" fill={col} />
        <circle cx="44" cy="24" r="3" fill={col} />
        {damage > 0.3 && <path d="M 22 12 L 28 17 L 34 11" stroke="#ff4d4d" strokeWidth="1.5" fill="none" />}
      </svg>
      <div>
        <div className="text-[10px] uppercase tracking-widest text-slate-400">Damage</div>
        <div className="tabular text-sm font-semibold" style={{ color: col }}>
          {pct}%
        </div>
      </div>
    </div>
  );
}

export function HUD(props: { settings: Settings; route: { x: number; z: number }[]; waypoint: { x: number; z: number } | null; hints: boolean }) {
  const h = useHud();
  const speed = props.settings.units === 'mph' ? h.speedKmh * 0.621371 : h.speedKmh;
  const unit = props.settings.units === 'mph' ? 'MPH' : 'KM/H';
  const navKm = h.navDistance >= 0 ? (h.navDistance >= 1000 ? `${(h.navDistance / 1000).toFixed(1)} km` : `${Math.round(h.navDistance)} m`) : '';
  const rainOverlay = h.cameraLabel === 'Cockpit' ? Math.min(1, (h.rain ?? 0) * 1.2) : 0;
  return (
    <div className="pointer-events-none absolute inset-0 select-none text-slate-100">
      {/* Windshield rain */}
      {rainOverlay > 0.02 && <div className="rain-glass absolute inset-0" style={{ opacity: rainOverlay * 0.7 }} />}

      {/* Top-left: time, weather, region, car */}
      <div className="hud-panel absolute left-4 top-4 flex items-center gap-4 rounded-2xl px-4 py-2.5">
        <div>
          <div className="tabular text-2xl font-semibold tracking-tight">{h.timeText}</div>
          <div className="text-[11px] uppercase tracking-widest text-slate-400">{h.hours < 6 || h.hours >= 20 ? 'Night' : h.hours < 8 ? 'Sunrise' : h.hours < 17 ? 'Day' : h.hours < 19.5 ? 'Golden Hour' : 'Sunset'}</div>
        </div>
        <div className="h-10 w-px bg-white/10" />
        <div>
          <div className="text-lg">
            {h.weatherIcon} <span className="align-middle text-sm font-medium text-slate-200">{h.weatherLabel}</span>
          </div>
          <div className="text-xs text-slate-400">{h.regionName}</div>
        </div>
        <div className="h-10 w-px bg-white/10" />
        <div>
          <div className="text-sm font-semibold text-amber-300">{h.carName}</div>
          <div className="text-[11px] uppercase tracking-widest text-slate-400">
            {h.cameraLabel} · {h.qualityLabel}
            {props.settings.showFps ? ` · ${h.fps} FPS` : ''}
          </div>
        </div>
      </div>

      {/* Top-right: damage & mode */}
      <div className="absolute right-4 top-4 flex flex-col items-end gap-2">
        <CarDamage damage={h.damage} />
        {h.mode === 'play' && (
          <div className="hud-panel rounded-xl px-4 py-2 text-right">
            <div className="text-[10px] uppercase tracking-widest text-slate-400">Checkpoint Run</div>
            <div className="tabular text-xl font-semibold text-amber-300">{h.score.toLocaleString()} pts</div>
            <div className="tabular text-xs text-slate-300">
              {h.checkpointsDone} cleared · {Math.floor(h.checkpointTime / 60)}:{String(Math.floor(h.checkpointTime % 60)).padStart(2, '0')}
            </div>
          </div>
        )}
        {props.hints && (
          <div className="hud-panel rounded-xl px-3 py-2 text-[11px] leading-5 text-slate-300">
            <span className="text-slate-400">WASD/Arrows</span> drive · <span className="text-slate-400">Space</span> handbrake · <span className="text-slate-400">C</span> camera ·{' '}
            <span className="text-slate-400">Q/E</span> indicators · <span className="text-slate-400">R</span> reset · <span className="text-slate-400">M</span> map · <span className="text-slate-400">Esc</span> menu
          </div>
        )}
      </div>

      {/* Notices */}
      {h.notice && (
        <div key={h.noticeId} className="fade-in absolute left-1/2 top-24 -translate-x-1/2 rounded-full border border-amber-300/40 bg-black/55 px-5 py-2 text-sm font-medium text-amber-100 backdrop-blur">
          {h.notice}
        </div>
      )}
      {h.wrongWay && (
        <div className="absolute left-1/2 top-40 -translate-x-1/2 rounded-lg bg-red-600/80 px-4 py-1.5 text-sm font-bold tracking-wider">WRONG WAY</div>
      )}
      {h.flipped && (
        <div className="absolute left-1/2 top-40 -translate-x-1/2 rounded-lg bg-amber-500/90 px-4 py-1.5 text-sm font-bold text-black">Vehicle upside down — press R to recover</div>
      )}
      {h.drifting && <div className="absolute left-1/2 top-[30%] -translate-x-1/2 text-2xl font-black italic tracking-wider text-cyan-300/90 drop-shadow-lg">DRIFT</div>}
      {h.nearPump && <div className="absolute left-1/2 bottom-28 -translate-x-1/2 rounded-full bg-emerald-500/80 px-4 py-1 text-xs font-semibold text-black">FUEL STATION</div>}

      {/* Bottom-right: speedometer, rpm, gear, fuel */}
      <div className="absolute bottom-4 right-4 flex items-end gap-3">
        <div className="hud-panel relative w-[290px] overflow-hidden rounded-3xl px-5 pb-4 pt-3">
          <div className="absolute inset-x-0 top-0 h-1 speed-bar opacity-80" />
          <div className="relative -mb-10 flex justify-center">
            <Gauge rpm={h.rpm} redline={h.redline} max={Math.ceil((h.redline * 1.12) / 1000) * 1000} />
          </div>
          <div className="relative flex flex-col items-center">
            <div className="tabular text-[78px] font-black leading-none tracking-tighter text-white drop-shadow">{Math.round(speed)}</div>
            <div className="text-xs font-semibold tracking-[0.35em] text-amber-300">{unit}</div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-black/40 text-2xl font-black text-amber-300">{h.gear}</div>
              <div className="text-[10px] uppercase leading-tight tracking-widest text-slate-400">Gear<br />Auto</div>
            </div>
            <div className="w-32">
              <div className="mb-1 flex justify-between text-[10px] uppercase tracking-widest text-slate-400">
                <span>Fuel</span>
                <span className="tabular text-slate-200">{Math.round(h.fuel * 100)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full transition-all" style={{ width: `${h.fuel * 100}%`, background: h.fuel < 0.15 ? '#ff4d4d' : 'linear-gradient(90deg,#3ddc84,#c6ff6b)' }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom-left: minimap & GPS */}
      <div className="absolute bottom-4 left-4 flex flex-col items-start gap-2">
        <div className="hud-panel relative rounded-full p-2">
          <Minimap route={props.route} waypoint={props.waypoint} size={230} />
          <div className="absolute inset-0 rounded-full shadow-[inset_0_0_30px_rgba(0,0,0,0.5)]" />
        </div>
        {h.navDistance >= 0 && (
          <div className="hud-panel flex items-center gap-3 rounded-xl px-4 py-2">
            <div className="text-2xl">📍</div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">Navigate to</div>
              <div className="text-sm font-semibold text-cyan-200">{h.navName}</div>
              <div className="tabular text-xs text-slate-300">{navKm} remaining</div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom-centre: damage advisory */}
      <div className="absolute bottom-4 left-1/2 hidden -translate-x-1/2" />
      {h.loaded && h.damage > 0.85 && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded bg-red-600/80 px-3 py-1 text-xs font-bold">Severe damage — performance reduced</div>
      )}
    </div>
  );
}

