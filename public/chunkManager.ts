// Chunk streaming: loads terrain/roads/city/vegetation chunks around the player within a
// view radius, switches terrain LOD by distance, builds physics colliders, and unloads
// far chunks safely (geometry disposed, colliders removed, signal registry cleaned).
import * as THREE from 'three';
import { CHUNK_SIZE, TERRAIN_SEGS } from './constants';
import { computeTerrainGrid, buildTerrainGeometry, colliderHeights, type TerrainGrid } from './terrainChunk';
import { RoadSegmentIndex, buildRoadChunk, type BoxCollider } from './roadMesh';
import { getRoadNetwork, type RoadNetwork } from './roadNetwork';
import { buildCityChunk, signalRegistry } from './cityGen';
import { buildVegetationChunk } from './vegetation';
import { buildLandmarksChunk } from './landmarks';
import { getMaterials } from '../assets/materials';
import type { PhysicsWorld } from '../physics/physics';
import type * as RAPIER from '@dimforge/rapier3d-compat';
import { chunkKey } from './noise';

interface Chunk {
  ix: number;
  iz: number;
  root: THREE.Group;
  grid: TerrainGrid;
  terrain: THREE.Mesh;
  lod: number;
  colliders: RAPIER.Collider[];
  veg: THREE.Group | null;
  vegGrass: boolean;
  vegWithTrees: boolean;
  tunnel: THREE.Object3D | null;
}

export interface StreamSettings {
  viewRadius: number; // chunks
  treeDensity: number;
  grass: boolean;
}

export class ChunkManager {
  readonly root = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private net: RoadNetwork;
  private segIndex: RoadSegmentIndex;
  private pw: PhysicsWorld;
  private settings: StreamSettings;
  private pci = { x: 1e9, z: 1e9 };
  private dirty = true;
  loadedCount = 0;
  private buildTimeMs = 0;

  constructor(scene: THREE.Scene, pw: PhysicsWorld, settings: StreamSettings) {
    this.pw = pw;
    this.settings = settings;
    this.net = getRoadNetwork();
    this.segIndex = new RoadSegmentIndex(this.net);
    scene.add(this.root);
  }

  get radius(): number {
    return this.settings.viewRadius;
  }

  setSettings(s: StreamSettings): void {
    this.settings = s;
    this.dirty = true;
    // Rebuild vegetation with new density (lazy: flag all chunks)
    for (const c of this.chunks.values()) c.vegWithTrees = false;
  }

  static chunkOf(x: number): number {
    return Math.floor(x / CHUNK_SIZE);
  }

  /** Returns a list of missing chunk keys around the position, nearest first. */
  private missing(px: number, pz: number): { ix: number; iz: number; d: number }[] {
    const cx = ChunkManager.chunkOf(px);
    const cz = ChunkManager.chunkOf(pz);
    const R = this.settings.viewRadius;
    const out: { ix: number; iz: number; d: number }[] = [];
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        if (dx * dx + dz * dz > (R + 0.5) * (R + 0.5)) continue;
        const ix = cx + dx;
        const iz = cz + dz;
        if (!this.chunks.has(chunkKey(ix, iz))) out.push({ ix, iz, d: dx * dx + dz * dz });
      }
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  /** Streams chunks: unloads far chunks, builds new ones within a time budget (ms). */
  update(px: number, pz: number, budgetMs: number): void {
    const cx = ChunkManager.chunkOf(px);
    const cz = ChunkManager.chunkOf(pz);
    if (cx !== this.pci.x || cz !== this.pci.z || this.dirty) {
      this.pci = { x: cx, z: cz };
      this.dirty = false;
      this.unloadFar(cx, cz);
    }
    const t0 = performance.now();
    const list = this.missing(px, pz);
    for (const c of list) {
      if (performance.now() - t0 > budgetMs) break;
      this.build(c.ix, c.iz);
    }
    this.updateLod(cx, cz, budgetMs - (performance.now() - t0));
  }

  /** Blocking preload used by the loading screen (async-friendly via yields). */
  async preload(px: number, pz: number, ring: number, onProgress: (pct: number) => void): Promise<void> {
    const cx = ChunkManager.chunkOf(px);
    const cz = ChunkManager.chunkOf(pz);
    const need: { ix: number; iz: number }[] = [];
    for (let dx = -ring; dx <= ring; dx++) for (let dz = -ring; dz <= ring; dz++) need.push({ ix: cx + dx, iz: cz + dz });
    for (let i = 0; i < need.length; i++) {
      const c = need[i];
      if (!this.chunks.has(chunkKey(c.ix, c.iz))) this.build(c.ix, c.iz);
      onProgress((i + 1) / need.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    this.pci = { x: cx, z: cz };
    this.updateLod(cx, cz, 1000);
  }

  private desiredLod(d: number): number {
    if (d <= 1) return 0;
    if (d <= 2) return 1;
    return 2;
  }

  private stepFor(lod: number): number {
    return lod === 0 ? 1 : lod === 1 ? 2 : 4;
  }

  private build(ix: number, iz: number): void {
    const t0 = performance.now();
    const ox = ix * CHUNK_SIZE;
    const oz = iz * CHUNK_SIZE;
    const root = new THREE.Group();
    const grid = computeTerrainGrid(ox, oz, TERRAIN_SEGS);
    const terrainGeo = buildTerrainGeometry(grid, 1);
    const terrain = new THREE.Mesh(terrainGeo, getMaterials().terrain);
    terrain.receiveShadow = true;
    terrain.castShadow = false;
    root.add(terrain);

    const colliders: RAPIER.Collider[] = [];
    colliders.push(this.pw.addHeightfield(ox, oz, colliderHeights(grid)));

    // Roads
    const segs = this.segIndex.get(ix, iz);
    const rm = buildRoadChunk(segs);
    const mats = getMaterials();
    if (rm.road) root.add(new THREE.Mesh(rm.road, mats.road));
    if (rm.marking) root.add(new THREE.Mesh(rm.marking, mats.marking));
    if (rm.tunnel) {
      const tm = new THREE.Mesh(rm.tunnel, mats.tunnel);
      tm.receiveShadow = true;
      root.add(tm);
    }
    if (rm.concrete) root.add(new THREE.Mesh(rm.concrete, mats.concrete));
    this.addBoxColliders(rm.colliders, colliders);

    // City & villages
    const city = buildCityChunk(ix, iz, this.net);
    root.add(city.group);
    this.addBoxColliders(city.colliders, colliders);

    // Landmarks
    root.add(buildLandmarksChunk(ix, iz));

    const chunk: Chunk = {
      ix,
      iz,
      root,
      grid,
      terrain,
      lod: 0,
      colliders,
      veg: null,
      vegGrass: false,
      vegWithTrees: false,
      tunnel: null,
    };
    this.chunks.set(chunkKey(ix, iz), chunk);
    this.root.add(root);
    this.loadedCount = this.chunks.size;
    this.buildVeg(chunk);
    this.buildTimeMs += performance.now() - t0;
  }

  private buildVeg(c: Chunk): void {
    if (c.veg) {
      c.root.remove(c.veg);
      disposeGroup(c.veg);
      c.veg = null;
    }
    const d = Math.max(Math.abs(c.ix - this.pci.x), Math.abs(c.iz - this.pci.z));
    const grass = this.settings.grass && d <= 1;
    const res = buildVegetationChunk(c.ix, c.iz, this.net, {
      treeDensity: this.settings.treeDensity,
      grass,
      grassDensity: 1,
    });
    c.veg = res.group;
    c.vegGrass = grass;
    c.vegWithTrees = true;
    c.root.add(res.group);
    this.addBoxColliders(res.colliders, c.colliders);
  }

  private addBoxColliders(list: BoxCollider[], out: RAPIER.Collider[]): void {
    this.pw.addBoxColliders(list, out);
  }

  private updateLod(cx: number, cz: number, budgetMs: number): void {
    const t0 = performance.now();
    for (const c of this.chunks.values()) {
      if (performance.now() - t0 > Math.max(2, budgetMs)) break;
      const d = Math.max(Math.abs(c.ix - cx), Math.abs(c.iz - cz));
      const lod = this.desiredLod(d);
      if (lod !== c.lod) {
        c.lod = lod;
        const old = c.terrain.geometry;
        c.terrain.geometry = buildTerrainGeometry(c.grid, this.stepFor(lod));
        old.dispose();
      }
      const wantGrass = this.settings.grass && d <= 1;
      if (wantGrass !== c.vegGrass) this.buildVeg(c);
    }
  }

  private unloadFar(cx: number, cz: number): void {
    const R = this.settings.viewRadius + 1.5;
    for (const [k, c] of this.chunks) {
      const dx = c.ix - cx;
      const dz = c.iz - cz;
      if (dx * dx + dz * dz > R * R) this.unload(k, c);
    }
    this.loadedCount = this.chunks.size;
  }

  private unload(k: number, c: Chunk): void {
    for (const col of c.colliders) this.pw.removeCollider(col);
    c.colliders = [];
    this.root.remove(c.root);
    signalRegistry.removeChunk(c.root);
    disposeGroup(c.root);
    c.terrain.geometry.dispose();
    this.chunks.delete(k);
  }

  /** Terrain height from the loaded chunk (fallback when physics is unavailable). */
  stats(): { loaded: number; buildMs: number } {
    return { loaded: this.chunks.size, buildMs: this.buildTimeMs };
  }

  dispose(): void {
    for (const [k, c] of this.chunks) this.unload(k, c);
    this.root.parent?.remove(this.root);
  }
}

function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !(m.geometry as THREE.BufferGeometry & { _shared?: boolean })._shared) {
      m.geometry.dispose();
    }
    if (o instanceof THREE.InstancedMesh) {
      o.dispose();
    }
  });
}
