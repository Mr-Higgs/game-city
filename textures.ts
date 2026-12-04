import * as THREE from 'three';

type TextureSet = {
  map: THREE.CanvasTexture;
  bumpMap?: THREE.CanvasTexture;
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
