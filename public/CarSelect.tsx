// Car selection with a live 3D turntable preview built from the same procedural model.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CARS, type CarSpec } from '../vehicles/carSpecs';
import { buildCarVisual } from '../vehicles/carModel';
import { Button, Bar } from './Shared';

function CarPreview({ spec }: { spec: CarSpec }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const holder = useRef<{ r: THREE.WebGLRenderer; root: THREE.Group; anim: number } | null>(null);

  useEffect(() => {
    const cv = ref.current!;
    const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    cam.position.set(6.2, 2.2, 6.4);
    cam.lookAt(0, 0.7, 0);
    const key = new THREE.DirectionalLight(0xfff2e0, 2.2);
    key.position.set(4, 6, 3);
    scene.add(key);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.6, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const root = new THREE.Group();
    scene.add(root);
    holder.current = { r, root, anim: 0 };
    const resize = () => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      r.setSize(w, h, false);
      cam.aspect = w / Math.max(1, h);
      cam.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    let t = 0;
    const loop = () => {
      t += 0.01;
      root.rotation.y = t * 0.6;
      r.render(scene, cam);
      if (holder.current) holder.current.anim = requestAnimationFrame(loop);
    };
    loop();
    (holder.current as unknown as { scene: THREE.Scene }).scene = scene;
    return () => {
      ro.disconnect();
      if (holder.current) cancelAnimationFrame(holder.current.anim);
      holder.current = null;
      r.dispose();
      pmrem.dispose();
    };
  }, []);

  useEffect(() => {
    const h = holder.current;
    if (!h) return;
    while (h.root.children.length) h.root.remove(h.root.children[0]);
    const vis = buildCarVisual(spec);
    vis.root.position.y = 0.02;
    // Center the model by its length
    vis.root.position.set(0, 0, 0);
    h.root.add(vis.root);
    const s = 4.2 / spec.length;
    h.root.scale.setScalar(s);
    h.root.position.y = 0.05;
    // Spin the wheels for a little life
    for (const w of vis.wheels) w.spin.rotation.x = 0.3;
  }, [spec]);

  return <canvas ref={ref} className="h-full w-full" />;
}

export function CarSelect(props: { selected: string; onSelect: (id: string) => void; onBack: () => void; title?: string }) {
  const [hover, setHover] = useState<string>(props.selected);
  const spec = CARS.find((c) => c.id === hover) ?? CARS[0];
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#070a10]/95 p-6 fade-in">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.3em] text-amber-300">Garage</div>
          <h2 className="text-3xl font-black tracking-tight">{props.title ?? 'Car Selection'}</h2>
        </div>
        <Button onClick={props.onBack}>← Back</Button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_380px] gap-6">
        <div className="relative min-h-0 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-slate-800/40 to-slate-950">
          <div className="absolute left-6 top-5 z-10">
            <div className="text-[11px] uppercase tracking-[0.25em] text-slate-400">{spec.style} · {spec.drivetrain}</div>
            <div className="text-4xl font-black">{spec.name}</div>
            <div className="mt-1 max-w-md text-sm text-slate-300">{spec.tagline}</div>
          </div>
          <div className="absolute inset-0 pt-16">
            <CarPreview spec={spec} />
          </div>
          <div className="absolute bottom-5 left-6 right-6 z-10 grid grid-cols-3 gap-4 text-sm">
            <Spec k="Power" v={`${spec.powerKw} kW`} />
            <Spec k="Torque" v={`${spec.peakTorque} Nm`} />
            <Spec k="Weight" v={`${spec.mass} kg`} />
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
          {CARS.map((c) => (
            <button
              key={c.id}
              type="button"
              onMouseEnter={() => setHover(c.id)}
              onFocus={() => setHover(c.id)}
              onClick={() => {
                setHover(c.id);
                props.onSelect(c.id);
              }}
              className={`btn rounded-xl border p-4 text-left ${props.selected === c.id ? 'border-amber-400 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:border-white/30'}`}
            >
              <div className="flex items-center justify-between">
                <div className="text-lg font-bold">{c.name}</div>
                {props.selected === c.id && <span className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-black">SELECTED</span>}
              </div>
              <div className="mb-3 text-xs text-slate-400">{c.tagline}</div>
              <StatBar label="Top speed" v={c.stats.speed} />
              <StatBar label="Acceleration" v={c.stats.accel} />
              <StatBar label="Handling" v={c.stats.handling} />
              <StatBar label="Braking" v={c.stats.braking} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Spec({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 backdrop-blur">
      <div className="text-[10px] uppercase tracking-widest text-slate-400">{k}</div>
      <div className="tabular font-semibold">{v}</div>
    </div>
  );
}

function StatBar({ label, v }: { label: string; v: number }) {
  return (
    <div className="mb-1.5">
      <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <span className="tabular">{Math.round(v * 100)}</span>
      </div>
      <Bar value={v} />
    </div>
  );
}
