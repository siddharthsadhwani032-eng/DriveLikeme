// Hosts a running game: owns the Game lifecycle, loading screen, HUD, overlays (pause, map,
// car garage, settings, environment) and keeps persisted settings applied to the game.
import { useEffect, useRef, useState } from 'react';
import { Game, type GameMode } from '../core/Game';
import type { Action } from '../core/input';
import type { Settings } from '../core/settings';
import { hudStore, useHud } from '../core/store';
import type { WeatherId } from '../environment/environment';
import type { CameraMode } from '../camera/cameraRig';
import { HUD } from './HUD';
import { WorldMap } from './WorldMap';
import { PauseMenu } from './PauseMenu';
import { CarSelect } from './CarSelect';
import { SettingsMenu } from './SettingsMenu';
import { Button } from './Shared';

type Overlay = null | 'pause' | 'map' | 'cars' | 'settings' | 'graphics' | 'env';

export function GameView(props: {
  settings: Settings;
  mode: GameMode;
  waypoint: { x: number; z: number; name: string } | null;
  onSettingsChange: (s: Settings) => void;
  onWaypointChange: (w: { x: number; z: number; name: string } | null) => void;
  onExit: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [progress, setProgress] = useState({ text: 'Starting', pct: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [route, setRoute] = useState<{ x: number; z: number }[]>([]);
  const [wp, setWp] = useState<{ x: number; z: number; name: string } | null>(null);
  const [tick, setTick] = useState(0);
  const hud = useHud();
  const settingsRef = useRef(props.settings);
  settingsRef.current = props.settings;
  const overlayRef = useRef<Overlay>(null);
  overlayRef.current = overlay;

  // Create the game once
  useEffect(() => {
    let cancelled = false;
    let game: Game | null = null;
    const onAction = (a: Action) => {
      if (a === 'pause') setOverlay((o) => (o === null ? 'pause' : null));
      if (a === 'map') setOverlay((o) => (o === 'map' ? null : 'map'));
      setTick((t) => t + 1);
    };
    hudStore.set({ loaded: false, notice: '' });
    Game.create(canvasRef.current!, settingsRef.current, props.mode, {
      onAction,
      onProgress: (text, pct) => {
        if (!cancelled) setProgress({ text, pct });
      },
    })
      .then((g) => {
        if (cancelled) {
          g.dispose();
          return;
        }
        game = g;
        gameRef.current = g;
        g.start();
        if (props.waypoint) {
          g.setWaypoint(props.waypoint.x, props.waypoint.z, props.waypoint.name);
        }
        setReady(true);
      })
      .catch((e: unknown) => {
        if (!cancelled) console.error("GAME INIT FAILED", e); setError(e instanceof Error ? (e.stack ?? e.message) : String(e));
      });
    return () => {
      cancelled = true;
      if (game) {
        game.dispose();
        gameRef.current = null;
      }
      hudStore.set({ loaded: false, paused: false });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the game in sync with settings
  useEffect(() => {
    gameRef.current?.applySettings(props.settings);
  }, [props.settings]);

  // Pause simulation while an overlay is open
  useEffect(() => {
    gameRef.current?.setPaused(overlay !== null);
  }, [overlay]);

  // Poll GPS route for the minimap & map (cheap)
  useEffect(() => {
    const id = setInterval(() => {
      const g = gameRef.current;
      if (!g) return;
      setRoute(g.routePoints.map((p) => ({ x: p.x, z: p.z })));
      setWp(g.waypoint);
    }, 250);
    return () => clearInterval(id);
  }, []);

  const game = gameRef.current;
  const show = (o: Overlay) => setOverlay(o);

  if (error) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#05070a] p-10">
        <div className="glass max-w-lg rounded-2xl p-6">
          <div className="text-lg font-bold text-red-300">The game could not start</div>
          <p className="mt-2 text-sm text-slate-300">{error}</p>
          <p className="mt-2 text-xs text-slate-500">This game needs a browser with WebGL 2 support and hardware acceleration enabled.</p>
          <div className="mt-4">
            <Button onClick={props.onExit}>Back to menu</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-black">
      <div className="absolute inset-0">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>

      {ready && (
        <HUD settings={props.settings} route={route} waypoint={wp ? { x: wp.x, z: wp.z } : null} hints={!overlay} />
      )}

      {!ready && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#05070a]">
          <div className="text-[11px] uppercase tracking-[0.4em] text-amber-300">Apex Horizon</div>
          <div className="mt-2 text-3xl font-black">Loading world</div>
          <div className="mt-6 h-1.5 w-80 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-amber-400 transition-all duration-300" style={{ width: `${Math.round(progress.pct * 100)}%` }} />
          </div>
          <div className="mt-3 text-xs text-slate-400">{progress.text} · {Math.round(progress.pct * 100)}%</div>
        </div>
      )}

      {ready && overlay === 'pause' && game && (
        <PauseMenu
          camLabel={hud.cameraLabel}
          timeOfDay={game.timeOfDay}
          weather={game.weatherId}
          timeFlowing={false}
          autoWeather={false}
          hasWaypoint={!!wp}
          onResume={() => show(null)}
          onMap={() => show('map')}
          onCars={() => show('cars')}
          onSettings={() => show('settings')}
          onGraphics={() => show('graphics')}
          onCamera={(m: CameraMode) => {
            game.setCameraMode(m);
            props.onSettingsChange({ ...props.settings, cameraMode: m });
            show(null);
          }}
          onReset={() => {
            game.resetCar();
            show(null);
          }}
          onClearGps={() => {
            game.clearWaypoint();
            props.onWaypointChange(null);
            setWp(null);
            setRoute([]);
          }}
          onQuit={props.onExit}
          onTime={(h) => game.setTimeOfDay(h)}
          onWeather={(w: WeatherId | 'auto') => game.setWeather(w)}
          onTimeFlow={(on) => game.setTimeScale(on ? 0.03 : 0)}
        />
      )}

      {ready && overlay === 'env' && game && (
        <PauseMenu
          camLabel={hud.cameraLabel}
          timeOfDay={game.timeOfDay}
          weather={game.weatherId}
          timeFlowing={false}
          autoWeather={false}
          hasWaypoint={!!wp}
          onResume={() => show(null)}
          onMap={() => show('map')}
          onCars={() => show('cars')}
          onSettings={() => show('settings')}
          onGraphics={() => show('graphics')}
          onCamera={() => show(null)}
          onReset={() => show(null)}
          onClearGps={() => show(null)}
          onQuit={props.onExit}
          onTime={(h) => game.setTimeOfDay(h)}
          onWeather={(w: WeatherId | 'auto') => game.setWeather(w)}
          onTimeFlow={(on) => game.setTimeScale(on ? 0.03 : 0)}
        />
      )}

      {ready && overlay === 'map' && game && (
        <WorldMap
          player={game.playerPosition}
          route={route}
          waypoint={wp}
          discovered={(id) => game.isDiscovered(id)}
          onSelect={(x, z, name) => {
            game.setWaypoint(x, z, name);
            props.onWaypointChange({ x, z, name });
            setWp({ x, z, name });
            setOverlay(null);
          }}
          onClearRoute={() => {
            game.clearWaypoint();
            props.onWaypointChange(null);
            setWp(null);
            setRoute([]);
          }}
          onClose={() => setOverlay(null)}
        />
      )}

      {ready && overlay === 'cars' && (
        <CarSelect
          selected={props.settings.car}
          onBack={() => setOverlay('pause')}
          onSelect={(id) => {
            props.onSettingsChange({ ...props.settings, car: id });
            void game?.setCar(id);
          }}
        />
      )}

      {overlay === 'settings' && (
        <SettingsMenu settings={props.settings} onChange={props.onSettingsChange} onBack={() => setOverlay('pause')} />
      )}
      {overlay === 'graphics' && (
        <SettingsMenu settings={props.settings} onChange={props.onSettingsChange} onBack={() => setOverlay('pause')} initialTab="graphics" />
      )}

      {ready && overlay === null && (
        <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2" />
      )}
      {ready && overlay === null && tick < 0 && <span />}
      {ready && overlay === null && (
        <button
          type="button"
          onClick={() => show('pause')}
          className="btn absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full border border-white/20 bg-black/40 px-3 py-1 text-xs text-slate-200 hover:bg-black/60"
          style={{ display: 'none' }}
        >
          Menu
        </button>
      )}
    </div>
  );
}
