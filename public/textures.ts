// Procedural canvas textures (no external image assets required).
import * as THREE from 'three';
import { mulberry32 } from '../world/noise';

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, size: number, seed: number, base: number, amp: number, count: number): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const v = Math.floor(base + (rnd() - 0.5) * amp * 2);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    const s = rnd() * 2.2 + 0.5;
    ctx.fillRect(rnd() * size, rnd() * size, s, s);
  }
}

/** Asphalt albedo: dark grey with aggregate speckles and subtle tyre polish. */
export function asphaltTexture(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = 'rgb(58,58,60)';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 11, 80, 40, 9000);
    speckle(ctx, s, 12, 40, 20, 4000);
    // Patch / repair blotches
    const rnd = mulberry32(99);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(30,30,32,${0.1 + rnd() * 0.12})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * s, rnd() * s, 10 + rnd() * 30, 6 + rnd() * 16, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Generic detail texture for terrain (tiled, grayscale around mid-grey). */
export function terrainDetailTexture(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = 'rgb(180,180,180)';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 21, 170, 60, 22000);
    speckle(ctx, s, 22, 210, 40, 9000);
  });
}

/** Concrete / pavement texture for sidewalks, bridges and tunnels. */
export function concreteTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = 'rgb(150,150,148)';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 31, 150, 30, 5000);
    ctx.strokeStyle = 'rgba(90,90,90,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, s, s);
  });
}

/** Lane marking albedo (white paint with slight wear). */
export function paintTexture(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, s) => {
    ctx.fillStyle = 'rgb(235,235,230)';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 41, 215, 25, 800);
  });
}

/** Grey noise used as a normal-like bump proxy for water and roughness variation. */
export function noiseTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    const rnd = mulberry32(55);
    // Smooth-ish value noise by blurring random pixels.
    const grid = new Float32Array(s * s);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const a = grid[y * s + x];
        const b = grid[y * s + ((x + 1) % s)];
        const c = grid[((y + 1) % s) * s + x];
        const d = grid[((y + 1) % s) * s + ((x + 1) % s)];
        const v = (a + b + c + d) * 0.25 * 255;
        const o = (y * s + x) * 4;
        img.data[o] = v;
        img.data[o + 1] = v;
        img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, false);
}
