// Static world layout: road graph nodes, road edges, rivers and landmarks.
// Roads are splines through these nodes; the road network drives terrain flattening,
// bridges (auto-detected over water), tunnels, traffic, GPS routing and the map.

export type RoadType = 'city' | 'highway' | 'country' | 'mountain' | 'forest' | 'coast';

export interface NodeDef {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: 'junction' | 'village' | 'viewpoint' | 'landmark';
  petrol?: boolean;
}

export interface EdgeDef {
  a: string;
  b: string;
  type: RoadType;
  via?: [number, number][];
  tunnel?: boolean;
}

export interface RiverDef {
  name: string;
  width: number;
  pts: [number, number][];
}

export interface LandmarkDef {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: 'lighthouse' | 'radio' | 'windmill' | 'tower' | 'stadium' | 'viewpoint';
  description: string;
}

export const ROAD_WIDTH: Record<RoadType, number> = {
  city: 10,
  highway: 14,
  country: 8,
  mountain: 8,
  forest: 6.5,
  coast: 8,
};

const nodes: NodeDef[] = [];
const GRID = 130;
for (let i = -2; i <= 2; i++) {
  for (let j = -2; j <= 2; j++) {
    nodes.push({
      id: `c${i}_${j}`,
      name: i === 0 && j === 0 ? 'Central Plaza' : `Downtown ${i + 3}-${j + 3}`,
      x: i * GRID,
      z: j * GRID,
      kind: 'junction',
      petrol: i === -2 && j === -2,
    });
  }
}
nodes.push(
  { id: 'eastJ', name: 'Eastgate Junction', x: 1400, z: 40, kind: 'junction', petrol: true },
  { id: 'millbrook', name: 'Millbrook', x: 2600, z: 80, kind: 'village', petrol: true },
  { id: 'farmX', name: 'Farm Crossing', x: 3400, z: -200, kind: 'village', petrol: true },
  { id: 'alpineGate', name: 'Alpine Gate', x: 1900, z: -1100, kind: 'junction' },
  { id: 'ridgeview', name: 'Ridgeview Overlook', x: 2300, z: -1700, kind: 'viewpoint' },
  { id: 'summit', name: 'Summit Peak', x: 2200, z: -2350, kind: 'viewpoint' },
  { id: 'forestGate', name: 'Forest Gate', x: -700, z: -500, kind: 'junction' },
  { id: 'lakeside', name: 'Lakeside', x: -1100, z: -900, kind: 'village' },
  { id: 'timber', name: 'Timber Town', x: -1700, z: -1300, kind: 'village', petrol: true },
  { id: 'glenRoad', name: 'Glen Road', x: -2100, z: -700, kind: 'junction' },
  { id: 'harbor', name: 'Harbor Bay', x: -2700, z: -300, kind: 'village' },
  { id: 'lighthouse', name: 'Lighthouse Point', x: -2780, z: 200, kind: 'landmark' },
  { id: 'beachSouth', name: 'Sunset Beach', x: -2800, z: 900, kind: 'village', petrol: true },
  { id: 'southernFarms', name: 'Southern Farms', x: 1600, z: 1400, kind: 'village', petrol: true },
  { id: 'orchard', name: 'Orchard Hills', x: 2400, z: 900, kind: 'village' },
  { id: 'radioSite', name: 'Radio Mast', x: 1700, z: -1500, kind: 'landmark' },
);
export const NODES: NodeDef[] = nodes;

const edges: EdgeDef[] = [];
for (let i = -2; i <= 2; i++) {
  for (let j = -2; j <= 2; j++) {
    if (i < 2) edges.push({ a: `c${i}_${j}`, b: `c${i + 1}_${j}`, type: 'city' });
    if (j < 2) edges.push({ a: `c${i}_${j}`, b: `c${i}_${j + 1}`, type: 'city' });
  }
}
edges.push(
  { a: 'c2_0', b: 'eastJ', type: 'highway', via: [[800, -60]] },
  { a: 'eastJ', b: 'millbrook', type: 'highway', via: [[2000, 120]] },
  { a: 'millbrook', b: 'farmX', type: 'country', via: [[3000, -120]] },
  { a: 'eastJ', b: 'alpineGate', type: 'mountain', via: [[1400, -300], [1550, -700]] },
  { a: 'alpineGate', b: 'ridgeview', type: 'mountain', via: [[2000, -1350]], tunnel: true },
  { a: 'ridgeview', b: 'summit', type: 'mountain', via: [[2450, -2000]] },
  { a: 'alpineGate', b: 'radioSite', type: 'mountain', via: [[1800, -1300]] },
  { a: 'c0_-2', b: 'forestGate', type: 'forest', via: [[-300, -420]] },
  { a: 'forestGate', b: 'lakeside', type: 'forest', via: [[-800, -700]] },
  { a: 'lakeside', b: 'timber', type: 'forest', via: [[-1400, -1150]] },
  { a: 'timber', b: 'glenRoad', type: 'forest', via: [[-1900, -1000]] },
  { a: 'glenRoad', b: 'harbor', type: 'coast', via: [[-2400, -500]] },
  { a: 'harbor', b: 'lighthouse', type: 'coast', via: [[-2750, -50]] },
  { a: 'lighthouse', b: 'beachSouth', type: 'coast', via: [[-2860, 560]] },
  { a: 'beachSouth', b: 'c-1_2', type: 'highway', via: [[-600, 600]] },
  { a: 'beachSouth', b: 'southernFarms', type: 'highway', via: [[-800, 1500]] },
  { a: 'southernFarms', b: 'orchard', type: 'country', via: [[2000, 1250]] },
  { a: 'orchard', b: 'millbrook', type: 'country', via: [[2550, 500]] },
  { a: 'c2_2', b: 'orchard', type: 'country', via: [[800, 600], [1600, 700]] },
  { a: 'c-2_-2', b: 'glenRoad', type: 'forest', via: [[-1300, -1000]] },
);
export const EDGES: EdgeDef[] = edges;

export const RIVERS: RiverDef[] = [
  {
    name: 'Silver River',
    width: 16,
    pts: [[1000, -1000], [980, -400], [1050, -60], [1010, 260], [1120, 700], [1040, 1250]],
  },
  {
    name: 'Lake Run',
    width: 12,
    pts: [[-900, -1400], [-1000, -1100], [-1150, -950], [-1300, -1050], [-1500, -800]],
  },
];

export const VILLAGE_IDS = ['millbrook', 'farmX', 'orchard', 'southernFarms', 'timber', 'harbor', 'lakeside', 'beachSouth'];

export const LANDMARKS: LandmarkDef[] = [
  { id: 'lh', name: 'Lighthouse Point', x: -2800, z: 170, kind: 'lighthouse', description: 'Historic coastal lighthouse overlooking the Pacific.' },
  { id: 'radio', name: 'Summit Radio Mast', x: 2230, z: -2320, kind: 'radio', description: 'Broadcast mast on the highest peak. Panoramic views.' },
  { id: 'mill', name: 'Farm Windmill', x: 3420, z: -240, kind: 'windmill', description: 'Restored windmill at Farm Crossing.' },
  { id: 'tower', name: 'Skyline Tower', x: 0, z: 0, kind: 'tower', description: 'Downtown landmark tower in Central Plaza.' },
  { id: 'vp', name: 'Ridgeview Overlook', x: 2310, z: -1690, kind: 'viewpoint', description: 'Scenic overlook above the alpine valley.' },
  { id: 'stadium', name: 'Orchard Stadium', x: 2420, z: 930, kind: 'stadium', description: 'Open-air arena in the Orchard Hills.' },
];

export function nodeById(id: string): NodeDef | undefined {
  return NODES.find((n) => n.id === id);
}
