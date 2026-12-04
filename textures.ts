import * as THREE from 'three';
import type { District } from './districts.ts';

type TextureSet = {
  map: THREE.CanvasTexture;
  bumpMap?: THREE.CanvasTexture;
  normalMap?: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
};

const cache = new Map<string, TextureSet | THREE.CanvasTexture | null>();

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function toTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function fillNoise(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  baseR: number,
  baseG: number,
  baseB: number,
  variance: number,
) {
  const img = ctx.createImageData(w, h);
  const rand = seeded(seed);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * variance;
    d[i] = Math.min(255, Math.max(0, baseR + n));
    d[i + 1] = Math.min(255, Math.max(0, baseG + n));
    d[i + 2] = Math.min(255, Math.max(0, baseB + n));
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function normalFromHeight(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, strength: number) {
  const { width, height } = canvas;
  const samples = ctx.getImageData(0, 0, width, height).data;
  const pixels = ctx.createImageData(width, height);
  const sample = (x: number, y: number) => samples[4 * (((y + height) % height) * width + (x + width) % width)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = (sample(x - 1, y) - sample(x + 1, y)) * strength / 255;
    const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength / 255;
    const inv = 127 / Math.hypot(dx, dy, 1);
    pixels.data.set([128 + dx * inv, 128 + dy * inv, 128 + inv, 255], (y * width + x) * 4);
  }
  ctx.putImageData(pixels, 0, 0);
  return toTexture(canvas, 1, 1, false);
}

type Wall = District | 'lobby';

export function wallTextures(style: Wall): TextureSet | null {
  if (cache.has(style)) return cache.get(style) as TextureSet | null;
  const size = 256;
  const cells = 4;
  const bay = size / cells;
  const diffuse = makeCanvas(size, size);
  const elevation = makeCanvas(size, size);
  const properties = makeCanvas(size, size);
  const emission = makeCanvas(size, size);
  if (!diffuse || !elevation || !properties || !emission) return null;
  const [dc, color] = diffuse;
  const [nc, relief] = elevation;
  const [rc, rough] = properties;
  const [ec, light] = emission;
  const random = seeded(52409 + style.charCodeAt(0));
  const prism = style === 'prism';
  const warehouse = style === 'ember';
  const home = style === 'lago';
  const shop = style === 'lobby';

  fillNoise(color, size, size, 918, 224, 221, 216, warehouse ? 37 : 23);
  fillNoise(relief, size, size, 918, 133, 133, 133, 14);
  rough.fillStyle = 'rgb(0,231,255)';
  rough.fillRect(0, 0, size, size);
  light.fillStyle = '#000';
  light.fillRect(0, 0, size, size);
  for (let row = 0; row < cells; row++) for (let col = 0; col < cells; col++) {
    const x = col * bay, y = row * bay;
    const inset = prism || shop ? 4 : warehouse ? 13 : home ? 17 : 12;
    const top = prism || shop ? 4 : warehouse ? 8 : 12;
    const w = bay - inset * 2;
    const h = shop ? 58 : prism ? 45 : warehouse ? 24 : home ? 31 : 36;
    const left = x + inset, head = y + top;
    const across = (ctx: CanvasRenderingContext2D, fill: string, at: number, thick: number) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y + at, bay, thick);
    };

    if (warehouse) for (const j of [17, 34, 51]) {
      across(color, '#b8b4ae', j, 1);
      across(relief, '#686868', j, 1);
    }
    if (prism) {
      color.fillStyle = '#a2acb0';
      color.fillRect(x + 1, y, 2, bay);
      across(color, '#879ca6', 49, 11);
    }
    across(color, shop ? '#3a4343' : '#a5a5a1', 61, 3);
    across(color, '#f0f0e9', 60, 1);
    across(relief, '#909090', 60, 2);
    across(relief, '#626262', 62, 2);
    const run = color.createLinearGradient(0, head + h, 0, y + bay);
    run.addColorStop(0, 'rgba(52,44,36,.29)');
    run.addColorStop(1, 'rgba(52,44,36,0)');
    color.fillStyle = run;
    color.fillRect(left - 1, head + h, w + 2, y + bay - head - h);
    color.fillStyle = '#474743';
    color.fillRect(left - 2, head - 2, w + 4, h + 4);
    color.fillStyle = home || !prism && !shop && !warehouse ? '#d7d3c4' : '#879198';
    color.fillRect(left, head, w, h);
    relief.fillStyle = '#c0c0c0';
    relief.fillRect(left, head, w, h);
    relief.fillStyle = '#454545';
    relief.fillRect(left + 2, head + 2, w - 4, h - 4);
    rough.fillStyle = 'rgb(86,61,0)';
    rough.fillRect(left + 2, head + 2, w - 4, h - 4);
    const lit = random() > .63;
    const blind = random() > .58;
    const blue = Math.round(49 + random() * 29);
    const glass = color.createLinearGradient(0, head, 0, head + h);
    glass.addColorStop(0, `rgb(${blue + 40},${blue + 68},${blue + 82})`);
    glass.addColorStop(.55, `rgb(${blue - 16},${blue + 8},${blue + 21})`);
    glass.addColorStop(1, `rgb(${blue - 28},${blue - 5},${blue + 2})`);
    color.fillStyle = glass;
    color.fillRect(left + 2, head + 2, w - 4, h - 4);

    if (blind) {
      for (let j = 5; j < h * .53; j += 3) {
        color.fillStyle = 'rgba(191,184,160,.52)';
        color.fillRect(left + 2, head + j, w - 4, 2);
      }
    } else {
      color.fillStyle = 'rgba(182,211,220,.16)';
      color.beginPath();
      color.moveTo(left + 2, head + 2);
      color.lineTo(left + w - 2, head + 2);
      color.lineTo(left + w - 2, head + h * .38);
      color.lineTo(left + 2, head + h * .68);
      color.fill();
    }
    if (lit) {
      const warm = light.createLinearGradient(0, head, 0, head + h);
      warm.addColorStop(0, blind ? '#c3895e' : '#f2b369');
      warm.addColorStop(1, '#573319');
      light.fillStyle = warm;
      light.fillRect(left + 2, head + 2, w - 4, h - 4);
    }
    for (const [ctx, fill] of [[color, '#677479'], [relief, '#b2b2b2'], [light, '#000']] as const) {
      ctx.fillStyle = fill;
      ctx.fillRect(left + (w >> 1) - 1, head + 2, 2, h - 4);
      ctx.fillRect(left + 2, head + Math.round(h * .36), w - 4, 2);
    }
    if (!shop) {
      color.fillStyle = '#dedbd1';
      color.fillRect(left - 3, head + h, w + 6, 2);
      relief.fillStyle = '#c9c9c9';
      relief.fillRect(left - 3, head + h, w + 6, 2);
    }
  }
  const result = {
    map: toTexture(dc),
    normalMap: normalFromHeight(nc, relief, 1.1),
    roughnessMap: toTexture(rc, 1, 1, false),
    emissiveMap: toTexture(ec),
  };
  cache.set(style, result);
  return result;
}

type StreetTexture = 'road' | 'pavers' | 'paint' | 'iron';

export function streetTextures(kind: StreetTexture): TextureSet | null {
  if (cache.has(kind)) return cache.get(kind) as TextureSet | null;
  const size = 256;
  const diffuse = makeCanvas(size, size);
  const elevation = makeCanvas(size, size);
  const properties = makeCanvas(size, size);
  if (!diffuse || !elevation || !properties) return null;
  const [dc, color] = diffuse;
  const [nc, relief] = elevation;
  const [rc, rough] = properties;
  const tile = kind === 'pavers';
  const road = kind === 'road';
  const iron = kind === 'iron';
  const value = tile ? 221 : road ? 191 : iron ? 153 : 231;
  const random = seeded(3570);
  fillNoise(color, size, size, 1150, value, value, value - 2, road ? 77 : 28);
  fillNoise(relief, size, size, 1150, 127, 127, 127, road ? 55 : 15);
  fillNoise(rough, size, size, 1150, 225, iron ? 177 : 232, 255, 22);
  if (tile) {
    for (let row = -1; row < 8; row++) for (let col = -1; col < 4; col++) {
      const x = col * 64 + (row % 2 ? 32 : 0), y = row * 32;
      const tone = random() > .5 ? '255,247,231' : '70,60,49';
      color.fillStyle = `rgba(${tone},${.05 + random() * .18})`;
      color.fillRect(x, y, 64, 32);
      for (const [ctx, seam] of [[color, '#989183'], [relief, '#383838']] as const) {
        ctx.fillStyle = seam;
        ctx.fillRect(x, y, 64, 2);
        ctx.fillRect(x, y, 2, 32);
      }
      color.fillStyle = 'rgba(252,252,245,.55)';
      color.fillRect(x + 2, y + 2, 61, 1);
    }
  } else if (road) {
    for (let n = 0; n < 36; n++) {
      const x = random() * size, y = random() * size, radius = 5 + random() * 28;
      const stain = color.createRadialGradient(x, y, 0, x, y, radius);
      stain.addColorStop(0, n % 3 ? 'rgba(57,52,49,.31)' : 'rgba(238,230,213,.48)');
      stain.addColorStop(1, 'rgba(120,115,104,0)');
      color.fillStyle = stain;
      color.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
    }
    for (let n = 0; n < 6; n++) {
      const x = 24 + random() * 200, y = 24 + random() * 200;
      const path = new Path2D();
      path.moveTo(x, y);
      path.lineTo(x + 9, y - 8);
      path.lineTo(x + 27, y - 11);
      path.lineTo(x + 32, y - 22);
      path.moveTo(x + 27, y - 11);
      path.lineTo(x + 24, y - 2);
      path.lineTo(x + 30, y + 3);
      for (const [ctx, stroke] of [[color, '#73706b'], [relief, '#555555'], [rough, '#adadad']] as const) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke(path);
      }
    }
  } else if (iron) {
    for (const [ctx, dark, pale] of [[color, '#4b4945', '#b4ada0'], [relief, '#535353', '#b8b8b8']] as const) {
      ctx.strokeStyle = dark;
      for (const radius of [117, 103, 91]) {
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(128, 128, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = pale;
      for (let y = 48; y <= 208; y += 12) for (let x = 44; x < 208; x += 14) {
        if (Math.hypot(x - 128, y - 128) < 87) ctx.fillRect(x + (y % 24 ? 5 : 0), y, 8, 3);
      }
    }
  } else {
    for (let i = 0; i < 1300; i++) {
      color.fillStyle = i % 8 ? 'rgba(74,67,57,.39)' : 'rgba(73,73,67,.66)';
      color.fillRect(random() * size, random() * size, 1 + random() * 7, 1 + random() * 2);
    }
  }
  const result = {
    map: toTexture(dc),
    normalMap: normalFromHeight(nc, relief, road ? .8 : .68),
    roughnessMap: toTexture(rc, 1, 1, false),
  };
  cache.set(kind, result);
  return result;
}

export function asphaltTextures(): TextureSet | null {
  if (cache.has('asphalt')) return cache.get('asphalt') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('asphalt', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 101, 224, 227, 232, 44);
  fillNoise(bctx, 256, 256, 101, 128, 128, 128, 76);
  const rand = seeded(202);
  // Subtle coarse mineral aggregate and oil/wear streaks
  for (let i = 0; i < 800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.7 + rand() * 1.6;
    const v = rand() > 0.45 ? 250 : 175;
    dctx.fillStyle = `rgba(${v},${v},${v},0.34)`;
    dctx.fillRect(x, y, r, r);
  }
  // Subtle micro-cracks
  dctx.strokeStyle = 'rgba(70,74,78,0.28)';
  bctx.strokeStyle = 'rgba(60,60,60,0.45)';
  dctx.lineWidth = 1;
  bctx.lineWidth = 1;
  for (let c = 0; c < 6; c++) {
    let x = rand() * 256;
    let y = rand() * 256;
    dctx.beginPath();
    bctx.beginPath();
    dctx.moveTo(x, y);
    bctx.moveTo(x, y);
    for (let s = 0; s < 10; s++) {
      x += (rand() - 0.5) * 24;
      y += (rand() - 0.5) * 24;
      dctx.lineTo(x, y);
      bctx.lineTo(x, y);
    }
    dctx.stroke();
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 4, 4, true),
    bumpMap: toTexture(bc, 4, 4, false),
  };
  cache.set('asphalt', set);
  return set;
}

export function concreteTextures(): TextureSet | null {
  if (cache.has('concrete')) return cache.get('concrete') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('concrete', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 303, 232, 229, 222, 18);
  fillNoise(bctx, 256, 256, 303, 134, 134, 134, 34);
  const rand = seeded(304);
  // Subtle concrete mottling
  for (let i = 0; i < 40; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const rad = 16 + rand() * 34;
    const g = dctx.createRadialGradient(x, y, 2, x, y, rad);
    const shade = rand() > 0.5 ? 245 : 205;
    g.addColorStop(0, `rgba(${shade},${shade - 2},${shade - 5},0.16)`);
    g.addColorStop(1, 'rgba(220,220,220,0)');
    dctx.fillStyle = g;
    dctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Paving expansion joints
  dctx.strokeStyle = 'rgba(130,126,118,0.42)';
  bctx.strokeStyle = 'rgba(55,55,55,0.7)';
  dctx.lineWidth = 2;
  bctx.lineWidth = 2;
  for (const pos of [0, 64, 128, 192]) {
    dctx.beginPath();
    dctx.moveTo(pos, 0);
    dctx.lineTo(pos, 256);
    dctx.moveTo(0, pos);
    dctx.lineTo(256, pos);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(pos, 0);
    bctx.lineTo(pos, 256);
    bctx.moveTo(0, pos);
    bctx.lineTo(256, pos);
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 3, 3, true),
    bumpMap: toTexture(bc, 3, 3, false),
  };
  cache.set('concrete', set);
  return set;
}

export function stuccoTextures(): TextureSet | null {
  if (cache.has('stucco')) return cache.get('stucco') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('stucco', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 404, 240, 239, 236, 16);
  fillNoise(bctx, 256, 256, 404, 128, 128, 128, 48);
  // Subtle architectural plaster horizontal courses + weathering near base
  dctx.strokeStyle = 'rgba(180,175,168,0.16)';
  bctx.strokeStyle = 'rgba(95,95,95,0.28)';
  dctx.lineWidth = 1;
  bctx.lineWidth = 1;
  for (let y = 32; y < 256; y += 32) {
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.lineTo(256, y);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(256, y);
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 2, true),
    bumpMap: toTexture(bc, 2, 2, false),
  };
  cache.set('stucco', set);
  return set;
}

export function facadeTextures(): TextureSet | null {
  if (cache.has('facade')) return cache.get('facade') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('facade', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 505, 232, 235, 238, 14);
  fillNoise(bctx, 256, 256, 505, 136, 136, 136, 24);
  // Precast architectural panels
  dctx.strokeStyle = 'rgba(120,130,138,0.32)';
  bctx.strokeStyle = 'rgba(65,65,65,0.65)';
  dctx.lineWidth = 2;
  bctx.lineWidth = 2;
  for (let x = 0; x < 256; x += 64) {
    dctx.beginPath();
    dctx.moveTo(x, 0);
    dctx.lineTo(x, 256);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x, 256);
    bctx.stroke();
  }
  for (let y = 0; y < 256; y += 32) {
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.lineTo(256, y);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(256, y);
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 3, true),
    bumpMap: toTexture(bc, 2, 3, false),
  };
  cache.set('facade', set);
  return set;
}

export function glassTextures(): TextureSet | null {
  if (cache.has('glass')) return cache.get('glass') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const rough = makeCanvas(256, 256);
  const emis = makeCanvas(256, 256);
  if (!diff || !rough || !emis) {
    cache.set('glass', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [rc, rctx] = rough;
  const [ec, ectx] = emis;
  dctx.fillStyle = '#a8c2cc';
  dctx.fillRect(0, 0, 256, 256);
  rctx.fillStyle = '#181818'; // glossy glass panes
  rctx.fillRect(0, 0, 256, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);

  const rand = seeded(606);
  const cols = 4;
  const rows = 2;
  const cw = 256 / cols;
  const ch = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;
      // Subtle interior room depth gradient inside each window pane
      const grad = dctx.createLinearGradient(x, y, x, y + ch);
      const tone = 135 + Math.floor(rand() * 48);
      grad.addColorStop(0, `rgb(${tone + 18},${tone + 26},${tone + 34})`);
      grad.addColorStop(0.55, `rgb(${tone - 10},${tone - 4},${tone + 6})`);
      grad.addColorStop(1, `rgb(${tone - 28},${tone - 22},${tone - 14})`);
      dctx.fillStyle = grad;
      dctx.fillRect(x + 4, y + 4, cw - 8, ch - 8);
      // Occasional subtle interior blind/curtain bar
      if (rand() > 0.55) {
        dctx.fillStyle = 'rgba(220,226,230,0.22)';
        dctx.fillRect(x + 4, y + 4, cw - 8, (ch - 8) * (0.25 + rand() * 0.35));
      }
      // Nighttime warm interior glow per pane
      const lit = rand();
      if (lit > 0.32) {
        const strength = Math.floor(140 + rand() * 115);
        const warmG = Math.floor(strength * (0.76 + rand() * 0.14));
        const warmB = Math.floor(strength * (0.45 + rand() * 0.18));
        ectx.fillStyle = `rgb(${strength},${warmG},${warmB})`;
        ectx.fillRect(x + 6, y + 6, cw - 12, ch - 12);
      }
      // Metallic window mullions
      dctx.strokeStyle = '#38464d';
      dctx.lineWidth = 6;
      dctx.strokeRect(x + 1, y + 1, cw - 2, ch - 2);
      rctx.strokeStyle = '#9a9a9a';
      rctx.lineWidth = 6;
      rctx.strokeRect(x + 1, y + 1, cw - 2, ch - 2);
    }
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 1, true),
    roughnessMap: toTexture(rc, 2, 1, false),
    emissiveMap: toTexture(ec, 2, 1, true),
  };
  cache.set('glass', set);
  return set;
}

export function sandTextures(): TextureSet | null {
  if (cache.has('sand')) return cache.get('sand') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('sand', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 707, 238, 229, 210, 22);
  fillNoise(bctx, 256, 256, 707, 128, 128, 128, 42);
  // Wind-blown coastal sand ripples
  for (let y = 0; y < 256; y += 6) {
    const wave = Math.sin(y * 0.25) * 14;
    dctx.strokeStyle = 'rgba(205,190,162,0.22)';
    bctx.strokeStyle = 'rgba(175,175,175,0.32)';
    dctx.lineWidth = 2;
    bctx.lineWidth = 2;
    dctx.beginPath();
    bctx.beginPath();
    for (let x = 0; x <= 256; x += 16) {
      const yy = y + Math.sin(x * 0.049 + wave) * 2.5;
      if (x === 0) {
        dctx.moveTo(x, yy);
        bctx.moveTo(x, yy);
      } else {
        dctx.lineTo(x, yy);
        bctx.lineTo(x, yy);
      }
    }
    dctx.stroke();
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 6, 6, true),
    bumpMap: toTexture(bc, 6, 6, false),
  };
  cache.set('sand', set);
  return set;
}

export function grassTextures(): TextureSet | null {
  if (cache.has('grass')) return cache.get('grass') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('grass', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 808, 204, 224, 194, 34);
  fillNoise(bctx, 256, 256, 808, 128, 128, 128, 60);
  const rand = seeded(809);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const len = 3 + rand() * 5;
    const light = rand() > 0.5;
    dctx.strokeStyle = light ? 'rgba(235,248,215,0.34)' : 'rgba(130,162,120,0.32)';
    dctx.lineWidth = 1;
    dctx.beginPath();
    dctx.moveTo(x, y);
    dctx.lineTo(x + (rand() - 0.5) * 3, y - len);
    dctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 4, 4, true),
    bumpMap: toTexture(bc, 4, 4, false),
  };
  cache.set('grass', set);
  return set;
}

export function woodTextures(): TextureSet | null {
  if (cache.has('wood')) return cache.get('wood') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('wood', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 909, 222, 206, 186, 16);
  fillNoise(bctx, 256, 256, 909, 130, 130, 130, 30);
  const rand = seeded(910);
  // Wood grain streaks
  for (let i = 0; i < 160; i++) {
    const y = rand() * 256;
    dctx.strokeStyle = rand() > 0.5 ? 'rgba(165,138,108,0.28)' : 'rgba(245,232,212,0.2)';
    bctx.strokeStyle = rand() > 0.5 ? 'rgba(95,95,95,0.3)' : 'rgba(165,165,165,0.25)';
    dctx.lineWidth = 1 + rand() * 1.5;
    bctx.lineWidth = 1;
    dctx.beginPath();
    bctx.beginPath();
    dctx.moveTo(0, y);
    bctx.moveTo(0, y);
    dctx.bezierCurveTo(85, y + (rand() - 0.5) * 6, 170, y + (rand() - 0.5) * 6, 256, y);
    bctx.bezierCurveTo(85, y + (rand() - 0.5) * 6, 170, y + (rand() - 0.5) * 6, 256, y);
    dctx.stroke();
    bctx.stroke();
  }
  // Plank seams
  dctx.strokeStyle = 'rgba(72,54,40,0.58)';
  bctx.strokeStyle = 'rgba(35,35,35,0.85)';
  dctx.lineWidth = 2;
  bctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.lineTo(256, y);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(256, y);
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 2, true),
    bumpMap: toTexture(bc, 2, 2, false),
  };
  cache.set('wood', set);
  return set;
}

export function metalTextures(): TextureSet | null {
  if (cache.has('metal')) return cache.get('metal') as TextureSet | null;
  const diff = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!diff || !bump) {
    cache.set('metal', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 256, 256, 1010, 224, 228, 232, 16);
  fillNoise(bctx, 256, 256, 1010, 128, 128, 128, 28);
  // Subtle brushed/corrugated ribs
  for (let x = 0; x < 256; x += 16) {
    const grad = dctx.createLinearGradient(x, 0, x + 16, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.16)');
    grad.addColorStop(0.5, 'rgba(120,128,136,0.16)');
    grad.addColorStop(1, 'rgba(255,255,255,0.12)');
    dctx.fillStyle = grad;
    dctx.fillRect(x, 0, 16, 256);

    const bgrad = bctx.createLinearGradient(x, 0, x + 16, 0);
    bgrad.addColorStop(0, 'rgba(210,210,210,0.45)');
    bgrad.addColorStop(0.5, 'rgba(70,70,70,0.45)');
    bgrad.addColorStop(1, 'rgba(210,210,210,0.45)');
    bctx.fillStyle = bgrad;
    bctx.fillRect(x, 0, 16, 256);
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 2, true),
    bumpMap: toTexture(bc, 2, 2, false),
  };
  cache.set('metal', set);
  return set;
}

export function barkTextures(): TextureSet | null {
  if (cache.has('bark')) return cache.get('bark') as TextureSet | null;
  const diff = makeCanvas(128, 256);
  const bump = makeCanvas(128, 256);
  if (!diff || !bump) {
    cache.set('bark', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 128, 256, 1111, 206, 192, 174, 24);
  fillNoise(bctx, 128, 256, 1111, 128, 128, 128, 45);
  // Horizontal palm trunk growth rings
  for (let y = 0; y < 256; y += 14) {
    dctx.strokeStyle = 'rgba(110,92,76,0.45)';
    bctx.strokeStyle = 'rgba(55,55,55,0.75)';
    dctx.lineWidth = 3;
    bctx.lineWidth = 3;
    dctx.beginPath();
    bctx.beginPath();
    dctx.moveTo(0, y);
    bctx.moveTo(0, y);
    dctx.lineTo(128, y + 2);
    bctx.lineTo(128, y + 2);
    dctx.stroke();
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 1, 3, true),
    bumpMap: toTexture(bc, 1, 3, false),
  };
  cache.set('bark', set);
  return set;
}

export function foliageTextures(): TextureSet | null {
  if (cache.has('foliage')) return cache.get('foliage') as TextureSet | null;
  const diff = makeCanvas(128, 128);
  const bump = makeCanvas(128, 128);
  if (!diff || !bump) {
    cache.set('foliage', null);
    return null;
  }
  const [dc, dctx] = diff;
  const [bc, bctx] = bump;
  fillNoise(dctx, 128, 128, 1212, 214, 232, 202, 26);
  fillNoise(bctx, 128, 128, 1212, 128, 128, 128, 52);
  // Organic leaf veins & frond striations
  dctx.strokeStyle = 'rgba(130,170,118,0.45)';
  bctx.strokeStyle = 'rgba(80,80,80,0.55)';
  dctx.lineWidth = 2;
  bctx.lineWidth = 2;
  for (let i = 0; i < 128; i += 8) {
    dctx.beginPath();
    dctx.moveTo(0, i);
    dctx.lineTo(128, i + 10);
    dctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, i);
    bctx.lineTo(128, i + 10);
    bctx.stroke();
  }
  const set: TextureSet = {
    map: toTexture(dc, 2, 2, true),
    bumpMap: toTexture(bc, 2, 2, false),
  };
  cache.set('foliage', set);
  return set;
}

export function stopSignTexture(): THREE.CanvasTexture | null {
  if (cache.has('stopSign')) return cache.get('stopSign') as THREE.CanvasTexture | null;
  const c = makeCanvas(256, 256);
  if (!c) {
    cache.set('stopSign', null);
    return null;
  }
  const [canvas, ctx] = c;
  ctx.fillStyle = '#b92222';
  ctx.fillRect(0, 0, 256, 256);
  // Crisp white octagonal border inset inside CircleGeometry(0.5, 8)
  ctx.save();
  ctx.translate(128, 128);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    const r = 112;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#f8f5ee';
  ctx.stroke();
  ctx.fillStyle = '#f8f5ee';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', 0, 4);
  ctx.restore();
  const tex = toTexture(canvas, 1, 1, true);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('stopSign', tex);
  return tex;
}

export function wheelRimTexture(): THREE.CanvasTexture | null {
  if (cache.has('wheelRim')) return cache.get('wheelRim') as THREE.CanvasTexture | null;
  const c = makeCanvas(128, 128);
  if (!c) {
    cache.set('wheelRim', null);
    return null;
  }
  const [canvas, ctx] = c;
  ctx.fillStyle = '#252a2e';
  ctx.fillRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);
  // Outer machined alloy lip
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#d8dee2';
  ctx.stroke();
  // 5 twin alloy spokes
  ctx.strokeStyle = '#cfd6da';
  ctx.lineWidth = 7;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
    ctx.lineTo(Math.cos(a) * 55, Math.sin(a) * 55);
    ctx.stroke();
  }
  // Center hub cap + lug bolts
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#bfc8ce';
  ctx.fill();
  ctx.fillStyle = '#404a52';
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + 0.3;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 9, Math.sin(a) * 9, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  const tex = toTexture(canvas, 1, 1, true);
  cache.set('wheelRim', tex);
  return tex;
}

export function contactShadowTexture(): THREE.CanvasTexture | null {
  if (cache.has('contactShadow')) return cache.get('contactShadow') as THREE.CanvasTexture | null;
  const c = makeCanvas(128, 128);
  if (!c) {
    cache.set('contactShadow', null);
    return null;
  }
  const [canvas, ctx] = c;
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(8,14,18,0.62)');
  g.addColorStop(0.55, 'rgba(8,14,18,0.28)');
  g.addColorStop(1, 'rgba(8,14,18,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = toTexture(canvas, 1, 1, true);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('contactShadow', tex);
  return tex;
}

export function lightPoolTexture(): THREE.CanvasTexture | null {
  if (cache.has('lightPool')) return cache.get('lightPool') as THREE.CanvasTexture | null;
  const c = makeCanvas(128, 128);
  if (!c) {
    cache.set('lightPool', null);
    return null;
  }
  const [canvas, ctx] = c;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,216,142,0.55)');
  g.addColorStop(0.45, 'rgba(255,192,108,0.22)');
  g.addColorStop(1, 'rgba(255,175,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = toTexture(canvas, 1, 1, true);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('lightPool', tex);
  return tex;
}
