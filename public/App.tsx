// Application shell: menu navigation, persisted settings, world map from the menu and
// game sessions (Play / Free Roam).
import { useState } from 'react';
import { loadSettings, saveSettings, type Settings } from './core/settings';
import type { GameMode } from './core/Game';
import { MainMenu } from './ui/MainMenu';
import { CarSelect } from './ui/CarSelect';
import { SettingsMenu } from './ui/SettingsMenu';
import { WorldMap } from './ui/WorldMap';
import { GameView } from './ui/GameView';
import { Button } from './ui/Shared';
import { getRoadLines } from './world/mapData';

type Screen = 'menu' | 'cars' | 'settings' | 'graphics' | 'map' | 'game';

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [mode, setMode] = useState<GameMode>('free');
  const [waypoint, setWaypoint] = useState<{ x: number; z: number; name: string } | null>(null);
  const [webglOk] = useState(() => {
    try {
      const c = document.createElement('canvas');
      return !!c.getContext('webgl2');
    } catch {
      return false;
    }
  });

  const update = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const startGame = (m: GameMode) => {
    setMode(m);
    setScreen('game');
  };

  if (!webglOk) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#05070a] p-10 text-slate-200">
        <div className="glass max-w-lg rounded-2xl p-6">
          <div className="text-lg font-bold text-red-300">WebGL 2 is required</div>
          <p className="mt-2 text-sm text-slate-300">Apex Horizon renders with WebGL 2. Enable hardware acceleration in your browser or try a current version of Chrome, Edge or Firefox.</p>
        </div>
      </div>
    );
  }

  if (screen === 'game') {
    return (
      <GameView
        settings={settings}
        mode={mode}
        waypoint={waypoint}
        onSettingsChange={update}
        onWaypointChange={setWaypoint}
        onExit={() => setScreen('menu')}
      />
    );
  }

  if (screen === 'cars') {
    return (
      <div className="menu-bg h-full w-full">
        <CarSelect selected={settings.car} onSelect={(id) => update({ ...settings, car: id })} onBack={() => setScreen('menu')} />
      </div>
    );
  }

  if (screen === 'settings' || screen === 'graphics') {
    return (
      <div className="menu-bg h-full w-full">
        <SettingsMenu settings={settings} onChange={update} onBack={() => setScreen('menu')} initialTab={screen === 'graphics' ? 'graphics' : 'controls'} />
      </div>
    );
  }

  if (screen === 'map') {
    return (
      <div className="menu-bg relative h-full w-full">
        <WorldMap
          player={null}
          route={[]}
          waypoint={waypoint}
          discovered={() => false}
          onSelect={(x, z, name) => {
            setWaypoint({ x, z, name });
            setScreen('menu');
          }}
          onClearRoute={() => setWaypoint(null)}
          onClose={() => setScreen('menu')}
        />
        <span className="hidden">{getRoadLines().length}</span>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      <MainMenu
        settings={settings}
        waypoint={waypoint}
        onPlay={() => startGame('play')}
        onFree={() => startGame('free')}
        onCars={() => setScreen('cars')}
        onMap={() => setScreen('map')}
        onSettings={() => setScreen('settings')}
        onGraphics={() => setScreen('graphics')}
      />
      {waypoint && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
          <Button small onClick={() => setWaypoint(null)}>
            Clear waypoint: {waypoint.name}
          </Button>
        </div>
      )}
    </div>
  );
}
