// Interactive world map: zoom/pan, roads by type, regions, landmarks, petrol stations,
// GPS waypoint selection by clicking, and the currently planned navigation route.
import { useEffect, useRef, useState } from 'react';
import { getMapImage, getRoadLines, MAP_EXTENT } from '../world/mapData';
import { LANDMARKS, NODES } from '../world/worldData';
import { getPetrolStations } from '../world/cityGen';
import { Button } from './Shared';

const ROAD_COL: Record<string, [string, number]> = {
  highway: ['#ffcf6b', 2.6],
  city: ['#f1f3f7', 1.6],
  country: ['#d7c79d', 1.3],
  mountain: ['#f2a16e', 1.5],
  forest: ['#9fd08f', 1.3],
  coast: ['#8fe0ff', 1.4],
};

const REGION_LABELS: { name: string; x: number; z: number }[] = [
  { name: 'DOWNTOWN METRO', x: 0, z: -180 },
  { name: 'HIGHLAND PEAKS', x: 2150, z: -2100 },
  { name: 'GREENWOOD FOREST', x: -1450, z: -1300 },
  { name: 'PACIFIC COAST', x: -3350, z: 300 },
  { name: 'ROLLING COUNTRYSIDE', x: 2100, z: 700 },
];

export interface WorldMapProps {
  player: { x: number; z: number; heading: number } | null;
  route: { x: number; z: number }[];
  waypoint: { x: number; z: number; name: string } | null;
  discovered: (id: string) => boolean;
  onSelect: (x: number, z: number, name: string) => void;
  onClearRoute: () => void;
  onClose: () => void;
}

export function WorldMap(props: WorldMapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState({ cx: props.player?.x ?? 0, cz: props.player?.z ?? 0, scale: 0.13 });
  const drag = useRef<{ x: number; y: number; moved: boolean; cx: number; cz: number } | null>(null);
  const [hover, setHover] = useState<string>('');

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(size.w * dpr);
    cv.height = Math.floor(size.h * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = size.w;
    const H = size.h;
    const s = view.scale;
    const toS = (x: number, z: number): [number, number] => [(x - view.cx) * s + W / 2, (z - view.cz) * s + H / 2];
    ctx.fillStyle = '#060a10';
    ctx.fillRect(0, 0, W, H);
    // Terrain image
    const img = getMapImage();
    const [ix0, iy0] = toS(-MAP_EXTENT, -MAP_EXTENT);
    const span = MAP_EXTENT * 2 * s;
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.95;
    ctx.drawImage(img, ix0, iy0, span, span);
    ctx.globalAlpha = 1;
    // Grid of kilometres
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const step = 1000;
    for (let gx = Math.floor((view.cx - W / 2 / s) / step) * step; gx < view.cx + W / 2 / s; gx += step) {
      const [X] = toS(gx, 0);
      ctx.beginPath();
      ctx.moveTo(X, 0);
      ctx.lineTo(X, H);
      ctx.stroke();
    }
    for (let gz = Math.floor((view.cz - H / 2 / s) / step) * step; gz < view.cz + H / 2 / s; gz += step) {
      const [, Y] = toS(0, gz);
      ctx.beginPath();
      ctx.moveTo(0, Y);
      ctx.lineTo(W, Y);
      ctx.stroke();
    }
    // Region labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 13px system-ui';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.letterSpacing = '3px';
    for (const r of REGION_LABELS) {
      const [X, Y] = toS(r.x, r.z);
      if (X > -200 && X < W + 200 && Y > -50 && Y < H + 50) ctx.fillText(r.name, X, Y);
    }
    ctx.letterSpacing = '0px';
    // Roads
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const l of getRoadLines()) {
      const [col, w] = ROAD_COL[l.type] ?? ['#ddd', 1.5];
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, Math.min(5, w * (0.6 + s * 6)));
      ctx.beginPath();
      const p = l.pts;
      for (let i = 0; i < p.length; i += 2) {
        const [X, Y] = toS(p[i], p[i + 1]);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
    // Route
    if (props.route.length > 1) {
      ctx.strokeStyle = 'rgba(63,208,255,0.95)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      props.route.forEach((p, i) => {
        const [X, Y] = toS(p.x, p.z);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      });
      ctx.stroke();
    }
    // Petrol stations
    ctx.font = 'bold 11px system-ui';
    for (const st of getPetrolStations()) {
      const [X, Y] = toS(st.x, st.z);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(X, Y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#04150a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', X, Y + 0.5);
    }
    // Nodes (destinations)
    for (const n of NODES) {
      if (n.kind === 'junction' && s < 0.05) continue;
      const [X, Y] = toS(n.x, n.z);
      if (X < -50 || X > W + 50 || Y < -20 || Y > H + 20) continue;
      ctx.fillStyle = n.kind === 'village' ? '#fde68a' : n.kind === 'viewpoint' ? '#a5f3fc' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(X, Y, n.kind === 'junction' ? 2.5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (n.kind !== 'junction' || s > 0.09) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = '11px system-ui';
        ctx.fillText(n.name, X + 7, Y);
      }
    }
    // Landmarks
    for (const l of LANDMARKS) {
      const [X, Y] = toS(l.x, l.z);
      const found = props.discovered(l.id);
      ctx.fillStyle = found ? '#ffd23f' : '#6b7280';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? 3 : 7;
        const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
        const px = X + Math.cos(a) * rr;
        const py = Y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = found ? '#fff7d6' : '#9ca3af';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '600 11px system-ui';
      ctx.fillText(found ? l.name : '???', X + 10, Y);
    }
    // Waypoint
    if (props.waypoint) {
      const [X, Y] = toS(props.waypoint.x, props.waypoint.z);
      ctx.fillStyle = '#3fd0ff';
      ctx.strokeStyle = '#04121a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X, Y - 22);
      ctx.lineTo(X + 10, Y - 8);
      ctx.lineTo(X - 10, Y - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(X, Y - 8, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#3fd0ff';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#04121a';
      ctx.font = 'bold 12px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚑', X, Y - 8);
    }
    // Player
    if (props.player) {
      const [X, Y] = toS(props.player.x, props.player.z);
      ctx.save();
      ctx.translate(X, Y);
      const fx = -Math.sin(props.player.heading);
      const fz = -Math.cos(props.player.heading);
      ctx.rotate(Math.atan2(fx, -fz));
      ctx.fillStyle = 'rgba(255,176,32,0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb020';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 8);
      ctx.lineTo(0, 4);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // Scale bar
    const barM = s > 0.2 ? 500 : s > 0.05 ? 2000 : 5000;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(16, H - 24, barM * s, 3);
    ctx.font = '11px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(`${barM >= 1000 ? barM / 1000 + ' km' : barM + ' m'}`, 16, H - 32);
  }, [size, view, props.route, props.waypoint, props.player, props.discovered]);

  const toWorld = (clientX: number, clientY: number): [number, number] => {
    const rect = ref.current!.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return [(px - size.w / 2) / view.scale + view.cx, (py - size.h / 2) / view.scale + view.cz];
  };

  const zoomBy = (f: number, at?: [number, number]) => {
    setView((v) => {
      const scale = Math.max(0.02, Math.min(1.2, v.scale * f));
      if (!at) return { ...v, scale };
      // keep world point under cursor fixed
      const wx = (at[0] - size.w / 2) / v.scale + v.cx;
      const wz = (at[1] - size.h / 2) / v.scale + v.cz;
      const cx = wx - (at[0] - size.w / 2) / scale;
      const cz = wz - (at[1] - size.h / 2) / scale;
      return { cx, cz, scale };
    });
  };

  const nearestName = (x: number, z: number): string => {
    let best = '';
    let bd = 260;
    for (const n of NODES) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) {
        bd = d;
        best = n.name;
      }
    }
    for (const l of LANDMARKS) {
      const d = Math.hypot(l.x - x, l.z - z);
      if (d < bd) {
        bd = d;
        best = l.name;
      }
    }
    return best || `Waypoint (${Math.round(x)}, ${Math.round(z)})`;
  };

  return (
    <div className="fixed inset-0 z-50 flex bg-black/80 backdrop-blur-sm fade-in">
      <div ref={wrap} className="relative flex-1 overflow-hidden">
        <canvas
          ref={ref}
          className="absolute inset-0 h-full w-full cursor-crosshair"
          onWheel={(e) => zoomBy(e.deltaY < 0 ? 1.18 : 1 / 1.18, [e.nativeEvent.offsetX, e.nativeEvent.offsetY])}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, moved: false, cx: view.cx, cz: view.cz };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const [wx, wz] = toWorld(e.clientX, e.clientY);
            const near = NODES.find((n) => Math.hypot(n.x - wx, n.z - wz) < 40 / view.scale);
            setHover(near ? near.name : '');
            const d = drag.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
            if (d.moved) setView((v) => ({ ...v, cx: d.cx - dx / v.scale, cz: d.cz - dy / v.scale }));
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d && !d.moved) {
              const [wx, wz] = toWorld(e.clientX, e.clientY);
              props.onSelect(Math.round(wx), Math.round(wz), nearestName(wx, wz));
            }
          }}
        />
        {hover && <div className="pointer-events-none absolute left-4 top-4 rounded bg-black/60 px-3 py-1 text-sm">{hover}</div>}
        <div className="absolute bottom-4 right-4 flex flex-col gap-2">
          <Button small onClick={() => zoomBy(1.4)}>＋ Zoom in</Button>
          <Button small onClick={() => zoomBy(1 / 1.4)}>－ Zoom out</Button>
          <Button small onClick={() => props.player && setView({ cx: props.player.x, cz: props.player.z, scale: Math.max(view.scale, 0.12) })}>
            ◎ Recenter
          </Button>
          <Button small onClick={() => setView({ cx: 0, cz: 0, scale: 0.05 })}>World view</Button>
        </div>
      </div>
      <aside className="glass flex w-[320px] flex-col gap-4 overflow-y-auto p-5">
        <div>
          <div className="text-[11px] uppercase tracking-[0.3em] text-amber-300">World Map</div>
          <div className="text-xl font-bold">Apex Horizon Region</div>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            Click anywhere to set a GPS waypoint. Scroll or use the buttons to zoom, drag to pan. Route and distance appear on the HUD minimap.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
          <Legend c="#ffcf6b" t="Highway" />
          <Legend c="#f1f3f7" t="City street" />
          <Legend c="#f2a16e" t="Mountain road" />
          <Legend c="#9fd08f" t="Forest road" />
          <Legend c="#8fe0ff" t="Coast road" />
          <Legend c="#22c55e" t="Petrol" />
        </div>
        <div className="flex gap-2">
          <Button small onClick={props.onClearRoute} disabled={!props.waypoint}>
            Clear GPS
          </Button>
          <Button small onClick={props.onClose}>
            Close (Esc)
          </Button>
        </div>
        {props.waypoint && (
          <div className="rounded-lg border border-cyan-400/30 bg-cyan-400/10 p-3 text-sm">
            <div className="text-[10px] uppercase tracking-widest text-cyan-300">Active waypoint</div>
            <div className="font-semibold">{props.waypoint.name}</div>
          </div>
        )}
        <div>
          <div className="mb-2 text-[11px] uppercase tracking-[0.2em] text-slate-400">Quick destinations</div>
          <div className="flex flex-col gap-1">
            {NODES.filter((n) => n.kind !== 'junction').map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => props.onSelect(n.x, n.z, n.name)}
                className="flex items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-slate-200 hover:bg-white/10"
              >
                <span>{n.name}</span>
                <span className="text-[10px] uppercase text-slate-500">{n.kind}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-[11px] uppercase tracking-[0.2em] text-slate-400">Landmarks</div>
          {LANDMARKS.map((l) => {
            const found = props.discovered(l.id);
            return (
              <div key={l.id} className="mb-2 rounded-md border border-white/5 bg-white/[0.03] p-2">
                <div className={`text-sm font-semibold ${found ? 'text-amber-200' : 'text-slate-500'}`}>{found ? l.name : 'Undiscovered landmark'}</div>
                <div className="text-xs text-slate-400">{found ? l.description : 'Drive nearby to discover.'}</div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

function Legend({ c, t }: { c: string; t: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-block h-2 w-5 rounded-full" style={{ background: c }} />
      {t}
    </div>
  );
}
