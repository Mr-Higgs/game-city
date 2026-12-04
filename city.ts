import * as THREE from 'three';
import { airportScenery, landingPad } from './aviation-scenery.ts';
import { airportTile, padOnTile } from './aviation-sites.ts';
import { CHUNK, CITY_EDGE, COAST, TILE, chunkWindow, districtAt, districts, type District } from './districts.ts';
import {
  asphaltTextures,
  barkTextures,
  concreteTextures,
  facadeTextures,
  foliageTextures,
  glassTextures,
  grassTextures,
  lightPoolTexture,
  metalTextures,
  sandTextures,
  stopSignTexture,
  stuccoTextures,
  woodTextures,
} from './textures.ts';

type Shape = 'box' | 'trunk' | 'leaf' | 'round' | 'peak' | 'sign' | 'pool';
export type Surface =
  | 'solid'
  | 'glass'
  | 'glow'
  | 'asphalt'
  | 'concrete'
  | 'sand'
  | 'grass'
  | 'facade'
  | 'metal'
  | 'wood'
  | 'bark'
  | 'foliage'
  | 'stop'
  | 'pool';
export type SolidBox = { x: number; y: number; z: number; w: number; h: number; d: number };
type Stamp = { matrix: THREE.Matrix4; tint: number };
type ChunkData = { group: THREE.Group; detail: THREE.Group; solids: SolidBox[] };

function createPalmFrondGeometry(): THREE.BufferGeometry {
  // Arched, tapered palm frond extending along +X from origin (0..1)
  const segments = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const widths = [0.06, 0.24, 0.28, 0.22, 0.13, 0.02];
  const archY = [0.0, 0.12, 0.14, 0.04, -0.14, -0.36];
  const droopV = [0.0, 0.04, 0.06, 0.05, 0.03, 0.0];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = t;
    const y = archY[i];
    const w = widths[i];
    const v = droopV[i];
    // Left edge, center spine (slightly raised), right edge
    positions.push(x, y - v, -w, x, y + 0.025, 0, x, y - v, w);
    uvs.push(0, t, 0.5, t, 1, t);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    // Left leaflet strip (both sides via DoubleSide on foliage)
    indices.push(a, a + 1, b, a + 1, b + 1, b);
    // Right leaflet strip
    indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createOrganicCanopyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.62, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ripple =
      1 +
      0.13 * Math.sin(x * 7.2 + y * 5.1) +
      0.09 * Math.cos(z * 8.4 - x * 4.3) +
      0.06 * Math.sin(y * 11.0 + z * 6.5);
    pos.setXYZ(i, x * ripple, y * ripple * 0.88, z * ripple);
  }
  geo.computeVertexNormals();
  return geo;
}

const shapes: Record<Shape, THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(),
  trunk: new THREE.CylinderGeometry(0.32, 0.48, 1, 9),
  leaf: createPalmFrondGeometry(),
  round: createOrganicCanopyGeometry(),
  peak: new THREE.ConeGeometry(0.72, 1, 4),
  sign: new THREE.CircleGeometry(0.5, 8, Math.PI / 8),
  pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};

const asphalt = 0x3b4146;
const concrete = 0xc9c2b2;
const sand = 0xebd3a4;
const paint = 0xe9ddb8;
const grass = 0x6f9162;

const nonCastingSurfaces = new Set<Surface>(['asphalt', 'sand', 'grass', 'pool']);

function rng(x: number, z: number) {
  let n = (Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) >>> 0;
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

class Stamps {
  readonly solids: SolidBox[] = [];
  private readonly models: THREE.Object3D[] = [];
  private readonly batches = new Map<string, Stamp[]>();
  private readonly object = new THREE.Object3D();

  model(model: THREE.Object3D) {
    this.models.push(model);
  }

  add(
    shape: Shape,
    tint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    detail = false,
    turn = 0,
    tilt = 0,
    surface: Surface = 'solid',
  ) {
    const key = [shape, surface, detail ? 'detail' : 'base'].join(':');
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, (batch = []));
    this.object.position.set(x, y, z);
    this.object.scale.set(w, h, d);
    this.object.rotation.set(0, turn, tilt, 'YXZ');
    this.object.updateMatrix();
    batch.push({ matrix: this.object.matrix.clone(), tint });
  }

  box(tint: number, x: number, y: number, z: number, w: number, h: number, d: number, detail = false, surface: Surface = 'solid') {
    this.add('box', tint, x, y, z, w, h, d, detail, 0, 0, surface);
  }

  solid(tint: number, x: number, y: number, z: number, w: number, h: number, d: number, surface: Surface = 'solid') {
    this.box(tint, x, y, z, w, h, d, false, surface);
    this.solids.push({ x, y, z, w, h, d });
  }

  finish(materials: Record<Surface, THREE.Material>): ChunkData {
    const group = new THREE.Group();
    if (this.models.length) group.add(...this.models);
    const detail = new THREE.Group();
    const color = new THREE.Color();
    group.add(detail);
    for (const [key, batch] of this.batches) {
      const [shape, surface, level] = key.split(':') as [Shape, Surface, string];
      const mesh = new THREE.InstancedMesh(shapes[shape], materials[surface], batch.length);
      mesh.castShadow = !nonCastingSurfaces.has(surface);
      mesh.receiveShadow = surface !== 'pool';
      batch.forEach(({ matrix, tint }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color.setHex(tint));
      });
      mesh.computeBoundingSphere();
      (level === 'detail' ? detail : group).add(mesh);
    }
    return { group, detail, solids: this.solids };
  }
}

function palm(s: Stamps, x: number, z: number, h: number, turn: number) {
  // Tree planter grate / sandy mulch bed
  s.box(0x8e8b6e, x, 0.088, z, 2.55, 0.04, 2.55, true, 'sand');
  // Curved two-stage ringed palm trunk
  const leanAngle = turn * 1.7;
  const lean = 0.07;
  const dx = Math.cos(leanAngle) * h * 0.038;
  const dz = -Math.sin(leanAngle) * h * 0.038;
  s.add('trunk', 0x8a725b, x, h * 0.25, z, 0.56, h * 0.52, 0.56, false, leanAngle, lean, 'bark');
  s.add('trunk', 0x947a62, x + dx, h * 0.72, z + dz, 0.43, h * 0.52, 0.43, false, leanAngle, -lean * 0.4, 'bark');
  s.solids.push({ x, y: h * 0.47, z, w: 0.52, h: h * 0.94, d: 0.52 });

  const crownX = x + dx * 1.15;
  const crownY = h * 0.97;
  const crownZ = z + dz * 1.15;
  // Coconut cluster at crown
  s.add('round', 0x5c4630, crownX, crownY - 0.28, crownZ, 0.55, 0.42, 0.55, true, 0, 0, 'bark');

  // 8 gracefully arched palm fronds in two natural tiers
  const frondColors = [0x357c52, 0x438e59, 0x559b5c, 0x3b844e];
  for (let i = 0; i < 8; i++) {
    const a = turn + (i * Math.PI) / 4 + (i % 2) * 0.14;
    const upper = i % 2 === 0;
    const length = h * (upper ? 0.52 : 0.6);
    s.add(
      'leaf',
      frondColors[i % frondColors.length],
      crownX,
      crownY + (upper ? 0.1 : -0.05),
      crownZ,
      length,
      length * 0.42,
      length * 0.65,
      false,
      a,
      upper ? 0.18 : -0.14,
      'foliage',
    );
  }
}

function tree(s: Stamps, x: number, z: number, h: number) {
  s.add('trunk', 0x6f5e48, x, h * 0.3, z, 0.52, h * 0.64, 0.52, false, 0, 0, 'bark');
  s.solids.push({ x, y: h * 0.32, z, w: 0.49, h: h * 0.64, d: 0.49 });
  s.add('round', 0x326f58, x, h * 0.74, z, h * 0.92, h * 0.86, h * 0.88, false, 0, 0, 'foliage');
  s.add('round', 0x4b8f66, x + h * 0.24, h * 0.9, z + h * 0.1, h * 0.64, h * 0.62, h * 0.66, false, 1.1, 0, 'foliage');
  s.add('round', 0x3e7f5a, x - h * 0.22, h * 0.84, z - h * 0.16, h * 0.58, h * 0.56, h * 0.6, false, 2.3, 0, 'foliage');
}

function streetlight(s: Stamps, x: number, z: number, side: number) {
  s.box(0x465256, x, 2.9, z, 0.15, 5.8, 0.15, true, 'metal');
  s.box(0x3a4549, x, 0.32, z, 0.28, 0.64, 0.28, true, 'metal');
  s.solids.push({ x, y: 2.9, z, w: 0.17, h: 5.8, d: 0.17 });
  s.box(0x465256, x + side * 0.63, 5.62, z, 1.4, 0.13, 0.15, true, 'metal');
  s.box(0xffe0a8, x + side * 1.24, 5.52, z, 0.52, 0.1, 0.32, true, 'glow');
  // Warm ground light pool visible at dusk/night (above road and promenade pavement)
  s.add('pool', 0xffcf88, x + side * 1.5, 0.12, z, 9.5, 1, 9.5, true, 0, 0, 'pool');
}

function stopSign(s: Stamps, x: number, z: number, facing: number) {
  const nx = Math.sin(facing);
  const nz = Math.cos(facing);
  s.box(0x6c777c, x, 1.14, z, 0.085, 2.28, 0.085, true, 'metal');
  s.add('sign', 0xd8dce0, x + nx * 0.052, 2.15, z + nz * 0.052, 0.76, 0.76, 1, true, facing, 0, 'metal');
  s.add('sign', 0xffffff, x + nx * 0.068, 2.15, z + nz * 0.068, 0.72, 0.72, 1, true, facing, 0, 'stop');
}

function bench(s: Stamps, x: number, z: number) {
  for (const dz of [-0.7, 0.7]) s.box(0x344349, x, 0.26, z + dz, 0.52, 0.45, 0.1, true, 'metal');
  s.box(0x9a6443, x, 0.53, z, 0.73, 0.11, 1.8, true, 'wood');
  s.box(0x9a6443, x + 0.31, 0.84, z, 0.1, 0.36, 1.8, true, 'wood');
  s.solids.push({ x, y: 0.36, z, w: 0.73, h: 0.72, d: 1.8 });
}

function building(s: Stamps, district: District, x: number, z: number, w: number, d: number, h: number, tint: number, seed: number) {
  const glassColor = district === 'prism' ? 0x628ea6 : 0x5c8492;
  const trim = district === 'prism' ? 0xb7c6c8 : 0xf4e3c8;
  const wallSurface: Surface = district === 'prism' ? 'facade' : district === 'ember' ? 'concrete' : 'solid';
  const trimSurface: Surface = district === 'prism' ? 'metal' : 'concrete';

  // Concrete foundation apron
  s.box(0x9a998e, x + 1.3, 0.087, z + 1, w + 2.4, 0.035, d + 2.8, false, 'concrete');
  s.solid(tint, x, 0.09 + h / 2, z, w, h, d, wallSurface);

  // Subtle architectural base plinth
  s.box(0x8c8a82, x, 0.42, z, w + 0.16, 0.66, d + 0.16, false, 'concrete');

  if (district === 'lago') {
    s.add('peak', seed > 0.5 ? 0xb4694f : 0x7a6d68, x, h + 1.15, z, w + 1, 2.5, d + 1, false, Math.PI / 4, 0, 'solid');
    s.box(trim, x, h + 0.03, z, w + 0.65, 0.22, d + 0.65, false, 'concrete');
  } else {
    s.box(trim, x, h + 0.05, z, w + 0.72, 0.42, d + 0.72, false, trimSurface);
    s.box(tint, x - w * 0.12, h + 0.93, z + d * 0.1, w * 0.51, 1.54, d * 0.41, false, wallSurface);
    // Rooftop HVAC unit detail
    s.box(0x88949a, x + w * 0.2, h + 0.58, z - d * 0.18, w * 0.18, 0.85, d * 0.18, true, 'metal');
    if (district === 'prism' && h > 36) {
      s.box(0x6d848e, x - w * 0.12, h + 2.2, z + d * 0.1, w * 0.4, 1.3, d * 0.32, false, 'metal');
      if (seed > 0.65) {
        s.add('trunk', 0x7b8d94, x - w * 0.12, h + 5.5, z + d * 0.1, 0.32, 6.2, 0.32, false, 0, 0, 'metal');
        s.box(0xff5240, x - w * 0.12, h + 8.75, z + d * 0.1, 0.34, 0.34, 0.34, false, 'glow');
      }
    }
    if (district === 'reef') {
      const accent = seed > 0.5 ? 0xe4746a : 0x4da09a;
      s.box(accent, x, h * 0.75, z, w + 0.28, 0.24, d + 0.28, false, 'metal');
      s.solid(accent, x + w / 2 + 0.8, 2.8, z, 2, 0.28, d * 0.89, 'metal');
      s.solid(trim, x + w / 2 + 0.81, 2.63, z, 1.96, 0.12, d * 0.89, 'concrete');
    }
  }

  const floors = Math.max(1, Math.floor((h - 1.3) / 3.35));
  for (let floor = 0; floor < floors; floor++) {
    const y = 2.07 + floor * 3.35;
    const lit = (floor + Math.floor(seed * 9)) % 3 === 0;
    const color = lit ? 0x8eb4c2 : glassColor;
    const near = h < 13;
    if (!near) {
      // Reflective architectural curtain-wall bands on every floor
      s.box(color, x, y, z, w + 0.14, 1.18, d * 0.86, floor % 2 === 1, 'glass');
      s.box(color, x, y, z, w * 0.86, 1.18, d + 0.14, floor % 2 === 1, 'glass');
    } else {
      for (const side of [-1, 1]) {
        for (const factor of [-0.27, 0, 0.27]) {
          s.box(color, x + w * factor, y, z + side * (d / 2), w * 0.14, 1.15, 0.16, true, 'glass');
          s.box(color, x + side * (w / 2), y, z + d * factor, 0.16, 1.15, d * 0.15, true, 'glass');
        }
      }
    }
  }
  // Glazed ground-floor lobby / doorway
  s.box(0x476874, x + w / 2 + 0.07, 1.3, z, 0.16, 2.4, district === 'ember' ? 4 : 2.2, true, 'glass');
  s.box(0x36444b, x + w / 2 + 0.05, 2.56, z, 0.24, 0.14, district === 'ember' ? 4.3 : 2.5, true, 'metal');
}

function waterfront(s: Stamps, x: number, z: number, random: () => number) {
  if (x >= 448) {
    // Dry sand slope + wet darker shoreline sand
    s.box(sand, 455, -0.29, z + 32, 14, 0.28, 64, false, 'sand');
    s.box(0xc9ab79, 462, -0.31, z + 32, 7, 0.18, 64, false, 'sand');
    return;
  }
  s.box(sand, x + 44, -0.14, z + 32, 40, 0.24, 64, false, 'sand');
  s.box(0xdac6aa, x + 42.8, 0.019, z + 32, 6.1, 0.12, 64, false, 'concrete');
  s.box(0xb67f6b, x + 45.9, 0.038, z + 32, 0.32, 0.12, 64, false, 'concrete');
  for (const offset of [14, 36, 56]) {
    palm(s, x + 39, z + offset, 6.6 + random() * 2.1, random() * Math.PI);
    bench(s, x + 44.7, z + offset + 4);
    streetlight(s, x + 40, z + offset + 7, 1);
  }
  if (Math.floor(z / TILE) % 3 === 0) {
    s.add('trunk', 0x8f7c6b, x + 57, 1.2, z + 44, 0.12, 2.4, 0.12, true, 0, 0, 'wood');
    s.add('peak', 0xe27b62, x + 57, 2.2, z + 44, 3.2, 1.05, 3.2, false, 0.64, 0, 'solid');
    s.add('trunk', 0x8e7a6a, x + 53, 1.02, z + 18, 0.11, 2.04, 0.11, true, 0, 0, 'wood');
    s.add('peak', 0x5ba39b, x + 53, 1.9, z + 18, 2.75, 0.9, 2.75, false, 0, 0, 'solid');
  }
}

function gridTile(s: Stamps, x: number, z: number) {
  if (airportTile(x, z)) {
    airportScenery(s, x, z);
    return;
  }
  const district = districtAt(x + 32, z + 32);
  const random = rng(x, z);
  if (x >= 384) waterfront(s, x, z, random);
  if (x >= 448) return;
  const coast = x === 384;
  const lot = coast ? 25 : 50;
  s.box(asphalt, x + 6, -0.058, z + 38, 12, 0.12, 52, false, 'asphalt');
  s.box(asphalt, x + (coast ? 18 : 32), -0.058, z + 6, coast ? 36 : TILE, 0.12, 12, false, 'asphalt');
  const pad = padOnTile(x, z);
  if (pad) {
    s.box(coast ? sand : grass, x + 12 + lot / 2, 0.012, z + 38, lot, 0.04, 52, false, coast ? 'sand' : 'grass');
    landingPad(s, pad.x, pad.z);
    return;
  }
  s.solid(concrete, x + 12 + lot / 2, -0.03, z + 38, lot, 0.24, 52, 'concrete');
  const ground = district === 'ember' ? 0x9c9b92 : district === 'reef' ? 0xd9c2a2 : grass;
  const groundSurface: Surface = district === 'ember' ? 'concrete' : district === 'reef' ? 'sand' : 'grass';
  s.box(ground, x + 15 + (lot - 6) / 2, 0.035, z + 38, lot - 6, 0.12, 46, false, groundSurface);
  s.box(0xdad0bc, x + 12.17, 0.026, z + 38, 0.34, 0.14, 52, false, 'concrete');
  s.box(0xdad0bc, x + 12 + lot / 2, 0.026, z + 12.18, lot, 0.14, 0.36, false, 'concrete');
  for (const offset of [22, 37, 52]) {
    s.box(paint, x + 6, 0.011, z + offset, 0.22, 0.018, 4.6, false, 'concrete');
    if (!coast || offset === 22) s.box(paint, x + offset, 0.011, z + 6, 4.6, 0.018, 0.22, false, 'concrete');
  }
  for (let stripe = 0; stripe < 6; stripe++) {
    s.box(0xf0e8d8, x + 1.9 + stripe * 1.62, 0.012, z + 12.8, 0.72, 0.016, 2.2, true, 'concrete');
    s.box(0xf0e8d8, x + 12.8, 0.012, z + 1.9 + stripe * 1.62, 2.2, 0.016, 0.72, true, 'concrete');
  }
  if (z > -CITY_EDGE) stopSign(s, x - 1.3, z - 3, Math.PI);
  if (x > -CITY_EDGE) stopSign(s, x - 3, z + 13.2, -Math.PI / 2);
  if (z < CITY_EDGE - TILE) stopSign(s, x + 13.4, z + 15.6, 0);
  if (!coast) stopSign(s, x + 15.6, z - 1.3, Math.PI / 2);
  streetlight(s, x + 13.16, z + 15, -1);
  streetlight(s, x + 13.16, z + 46, -1);
  const palette = districts[district].colors;
  const tint = () => palette[Math.floor(random() * palette.length)];
  if (district === 'prism') {
    const centrality = Math.max(0, 1 - Math.hypot(x + 5, z + 110) / 350);
    const h = 14 + random() * 22 + centrality * (16 + random() * 31);
    building(s, district, x + 27, z + 35, 18 + random() * 3, 28, h, tint(), random());
    building(s, district, x + 49, z + 43, 16, 23, 12 + random() * 18 + centrality * 21, tint(), random());
    tree(s, x + 47, z + 21, 5.3);
    tree(s, x + 55, z + 21, 4.6);
  } else if (district === 'ember') {
    building(s, district, x + 34, z + 31, 35, 23, 7 + random() * 5, tint(), random());
    for (let i = 0; i < 3; i++) {
      const cx = x + 24 + i * 11;
      s.solid([0x9e5642, 0x537b7e, 0xc89048][i], cx, 1.42, z + 52, 8.8, 2.68, 3.4, 'metal');
      for (let rib = -3; rib <= 3; rib++) s.box(0xbca088, cx + rib * 1.1, 1.43, z + 53.71, 0.105, 2.48, 0.08, true, 'metal');
    }
    if ((x + z) % 192 === 0) {
      s.box(0xd89646, x + 54, 10, z + 52, 1.2, 20, 1.2, false, 'metal');
      s.box(0xd89646, x + 46, 20, z + 52, 18, 1.15, 1.15, false, 'metal');
      s.box(0x636764, x + 39, 16.5, z + 52, 0.14, 6.8, 0.14, true, 'metal');
    }
  } else if (district === 'lago') {
    for (const dx of [25, 48]) {
      building(s, district, x + dx, z + 38 + random() * 6, 13.7, 16.7, 4.4 + random() * 2.8, tint(), random());
      tree(s, x + dx + 4.2, z + 22, 4.5 + random() * 2);
      s.box(0xcbc1aa, x + dx - 2, 0.101, z + 18.4, 2.2, 0.023, 10.2, false, 'concrete');
    }
  } else {
    const dx = coast ? 24 : 31;
    building(s, district, x + dx, z + 34, coast ? 14 : 24, 25, 8 + random() * (coast ? 7 : 15), tint(), random());
    if (!coast) building(s, district, x + 51, z + 43, 13, 23, 7 + random() * 9, tint(), random());
    palm(s, x + dx + 4, z + 53, 5.6, random() * Math.PI);
    if (!coast) palm(s, x + 52, z + 20, 7.4, random() * Math.PI);
  }
}

export type SkyState = {
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  horizon: THREE.Color;
  zenith: THREE.Color;
  fogColor: THREE.Color;
};

export class City {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, ChunkData>();
  private readonly materials: Record<Surface, THREE.Material>;
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly glowMat: THREE.MeshStandardMaterial;
  private readonly poolMat: THREE.MeshBasicMaterial;
  private readonly ocean: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor() {
    const stuccoTex = stuccoTextures();
    const facadeTex = facadeTextures();
    const asphaltTex = asphaltTextures();
    const concreteTex = concreteTextures();
    const sandTex = sandTextures();
    const grassTex = grassTextures();
    const woodTex = woodTextures();
    const metalTex = metalTextures();
    const barkTex = barkTextures();
    const foliageTex = foliageTextures();
    const glassTex = glassTextures();
    const stopTex = stopSignTexture();
    const poolTex = lightPoolTexture();

    this.glassMat = new THREE.MeshPhysicalMaterial({
      map: glassTex?.map ?? null,
      roughnessMap: glassTex?.roughnessMap ?? null,
      emissiveMap: glassTex?.emissiveMap ?? null,
      roughness: 0.22,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.5,
      emissive: 0xffc882,
      emissiveIntensity: 0,
    });
    this.glowMat = new THREE.MeshStandardMaterial({
      roughness: 0.25,
      metalness: 0.1,
      emissive: 0xffd088,
      emissiveIntensity: 0,
    });
    this.poolMat = new THREE.MeshBasicMaterial({
      map: poolTex ?? null,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.materials = {
      solid: new THREE.MeshStandardMaterial({
        map: stuccoTex?.map ?? null,
        bumpMap: stuccoTex?.bumpMap ?? null,
        bumpScale: 0.04,
        roughness: 0.88,
        metalness: 0.02,
      }),
      facade: new THREE.MeshStandardMaterial({
        map: facadeTex?.map ?? null,
        bumpMap: facadeTex?.bumpMap ?? null,
        bumpScale: 0.035,
        roughness: 0.62,
        metalness: 0.12,
      }),
      asphalt: new THREE.MeshStandardMaterial({
        map: asphaltTex?.map ?? null,
        bumpMap: asphaltTex?.bumpMap ?? null,
        bumpScale: 0.05,
        roughness: 0.84,
        metalness: 0.04,
      }),
      concrete: new THREE.MeshStandardMaterial({
        map: concreteTex?.map ?? null,
        bumpMap: concreteTex?.bumpMap ?? null,
        bumpScale: 0.035,
        roughness: 0.88,
        metalness: 0.02,
      }),
      sand: new THREE.MeshStandardMaterial({
        map: sandTex?.map ?? null,
        bumpMap: sandTex?.bumpMap ?? null,
        bumpScale: 0.05,
        roughness: 0.94,
        metalness: 0.0,
      }),
      grass: new THREE.MeshStandardMaterial({
        map: grassTex?.map ?? null,
        bumpMap: grassTex?.bumpMap ?? null,
        bumpScale: 0.05,
        roughness: 0.92,
        metalness: 0.0,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: woodTex?.map ?? null,
        bumpMap: woodTex?.bumpMap ?? null,
        bumpScale: 0.05,
        roughness: 0.78,
        metalness: 0.02,
      }),
      metal: new THREE.MeshStandardMaterial({
        map: metalTex?.map ?? null,
        bumpMap: metalTex?.bumpMap ?? null,
        bumpScale: 0.04,
        roughness: 0.36,
        metalness: 0.68,
        envMapIntensity: 1.2,
      }),
      bark: new THREE.MeshStandardMaterial({
        map: barkTex?.map ?? null,
        bumpMap: barkTex?.bumpMap ?? null,
        bumpScale: 0.06,
        roughness: 0.92,
        metalness: 0.0,
      }),
      foliage: new THREE.MeshStandardMaterial({
        map: foliageTex?.map ?? null,
        bumpMap: foliageTex?.bumpMap ?? null,
        bumpScale: 0.04,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
      stop: new THREE.MeshStandardMaterial({
        map: stopTex ?? null,
        roughness: 0.38,
        metalness: 0.15,
      }),
      glass: this.glassMat,
      glow: this.glowMat,
      pool: this.poolMat,
    };

    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(COAST + CITY_EDGE, CITY_EDGE * 2),
      new THREE.MeshStandardMaterial({ color: 0x9b9a8a, roughness: 0.95, metalness: 0 }),
    );
    base.rotation.x = -Math.PI / 2;
    base.position.set((COAST - CITY_EDGE) / 2, -0.17, 0);
    base.receiveShadow = true;

    const geometry = new THREE.PlaneGeometry(3200, 3900);
    this.ocean = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uLight: { value: 1 },
          uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
          uSunColor: { value: new THREE.Color(0xfff1dc) },
          uHorizon: { value: new THREE.Color(0x9ecde0) },
          uZenith: { value: new THREE.Color(0x1e66a6) },
          uFogColor: { value: new THREE.Color(0x9ecde0) },
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }`,
        fragmentShader: `
          varying vec3 vWorld;
          uniform float uTime;
          uniform float uLight;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uHorizon;
          uniform vec3 uZenith;
          uniform vec3 uFogColor;

          float waveHeight(vec2 p, float t) {
            float w = 0.0;
            w += sin(p.x * 0.24 + p.y * 0.14 + t * 1.15) * 0.35;
            w += sin(p.x * 0.52 - p.y * 0.39 + t * 1.55) * 0.22;
            w += sin(p.x * 1.18 + p.y * 0.87 - t * 2.10) * 0.11;
            w += sin(p.x * 2.35 - p.y * 1.92 + t * 2.65) * 0.055;
            return w;
          }

          void main() {
            vec2 p = vWorld.xz;
            vec3 viewVec = cameraPosition - vWorld;
            float dist = length(viewVec);
            vec3 V = viewVec / max(dist, 0.001);

            // Distance-attenuated multi-octave normal perturbation
            float detail = 1.0 - smoothstep(140.0, 520.0, dist);
            float eps = 0.35;
            float hC = waveHeight(p, uTime);
            float hX = waveHeight(p + vec2(eps, 0.0), uTime);
            float hZ = waveHeight(p + vec2(0.0, eps), uTime);
            vec3 N = normalize(vec3((hC - hX) * 0.32 * detail, 1.0, (hC - hZ) * 0.32 * detail));

            // Coastal depth gradient (turquoise shallow shelf to deep Atlantic)
            float surf = p.x - 459.0 + sin(p.y * 0.075) * 0.8 + sin(p.y * 0.21 + uTime * 0.4) * 0.35;
            float shallow = 1.0 - smoothstep(2.0, 68.0, surf);
            vec3 deepCol = vec3(0.015, 0.14, 0.26);
            vec3 shallowCol = vec3(0.05, 0.44, 0.46);
            vec3 waterCol = mix(deepCol, shallowCol, shallow) * (0.2 + 0.8 * uLight);

            // Schlick Fresnel sky reflection
            float cosTheta = clamp(dot(N, V), 0.0, 1.0);
            float fresnel = 0.035 + 0.965 * pow(1.0 - cosTheta, 4.2);
            vec3 R = reflect(-V, N);
            vec3 skyRefl = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.65));
            vec3 color = mix(waterCol, skyRefl, fresnel * 0.86);

            // Sun specular glitter path across ripples
            vec3 L = normalize(uSunDir);
            vec3 H = normalize(L + V);
            float specTight = pow(max(dot(N, H), 0.0), 210.0) * 1.9;
            float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.18;
            color += uSunColor * (specTight + specBroad) * smoothstep(0.22, 0.45, uLight);

            // Organic breaking shoreline surf & lacy nearshore foam
            float surfZone = 1.0 - smoothstep(1.5, 22.0, surf);
            float warp = sin(p.y * 0.14 + uTime * 0.25) * 1.4 + cos(p.y * 0.37 - uTime * 0.35) * 0.6;
            float surfWave1 = sin((surf + warp) * 0.85 - uTime * 1.45);
            float surfWave2 = sin((surf - warp * 0.5) * 1.9 - uTime * 1.95);
            float breakup = 0.55 + 0.45 * sin(p.y * 0.62 + surf * 0.4 + uTime * 0.4);
            float foamLine = smoothstep(0.68, 0.97, surfWave1 * 0.7 + surfWave2 * 0.3) * surfZone * breakup * smoothstep(-1.2, 2.5, surf);
            float shoreWash = (1.0 - smoothstep(0.0, 3.4, surf)) * smoothstep(-1.4, 0.7, surf);
            vec3 foamCol = mix(vec3(0.28, 0.34, 0.42), vec3(0.95, 0.97, 0.98), uLight);
            color = mix(color, foamCol, clamp(foamLine * 0.52 + shoreWash * 0.75, 0.0, 0.82));

            // Seamless atmospheric distance fog
            float fogFactor = smoothstep(128.0, 490.0, dist);
            color = mix(color, uFogColor, fogFactor);

            gl_FragColor = vec4(color, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.set(2030, -0.22, 0);
    this.group.add(base, this.ocean);
  }

  update(x: number, z: number, seconds: number, sunlight: number, sky?: SkyState) {
    const uniforms = this.ocean.material.uniforms;
    uniforms.uTime.value = seconds;
    uniforms.uLight.value = 0.16 + sunlight * 0.84;
    if (sky) {
      uniforms.uSunDir.value.copy(sky.sunDirection);
      uniforms.uSunColor.value.copy(sky.sunColor);
      uniforms.uHorizon.value.copy(sky.horizon);
      uniforms.uZenith.value.copy(sky.zenith);
      uniforms.uFogColor.value.copy(sky.fogColor);
    }

    const night = Math.max(0, 1 - sunlight * 1.45);
    this.glassMat.emissiveIntensity = night * 1.15;
    this.glowMat.emissiveIntensity = 0.15 + night * 2.4;
    this.poolMat.opacity = night * 0.72;

    const current = new Set<string>();
    for (const [i, j] of chunkWindow(x, z)) {
      const key = `${i},${j}`;
      current.add(key);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        const s = new Stamps();
        for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) gridTile(s, i * CHUNK + u * TILE, j * CHUNK + v * TILE);
        chunk = s.finish(this.materials);
        this.chunks.set(key, chunk);
        this.group.add(chunk.group);
      }
      const dx = Math.max(i * CHUNK - x, x - (i + 1) * CHUNK, 0);
      const dz = Math.max(j * CHUNK - z, z - (j + 1) * CHUNK, 0);
      chunk.detail.visible = dx * dx + dz * dz < 165 * 165;
    }
    for (const [key, chunk] of this.chunks) {
      if (current.has(key)) continue;
      this.group.remove(chunk.group);
      chunk.group.traverse(obj => {
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
      });
      this.chunks.delete(key);
    }
  }

  collisionChunks(): ReadonlyMap<string, ChunkData> {
    return this.chunks;
  }
}
