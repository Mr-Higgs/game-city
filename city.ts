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
  streetTextures,
  stuccoTextures,
  wallTextures,
  woodTextures,
} from './textures.ts';
import type { FacadeMaterial, SceneMaterials, StreetSurface } from './scene-materials.ts';
import { duskLights } from './weather.ts';

type Shape = 'box' | 'trunk' | 'leaf' | 'round' | 'peak' | 'sign' | 'pool' | 'face' | 'cover' | 'tank';
export type Surface =
  | 'solid'
  | 'glass'
  | 'glow'
  | 'neon'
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
  | 'pool'
  | 'road'
  | 'pavers'
  | 'paint'
  | 'iron'
  | 'lobby'
  | District;
export type SolidBox = { x: number; y: number; z: number; w: number; h: number; d: number };
type Stamp = { matrix: THREE.Matrix4; tint: number };
type ChunkData = { group: THREE.Group; detail: THREE.Group; solids: SolidBox[] };
export interface CityBatching {
  material(source: THREE.Material): THREE.Material;
  mesh(shape: THREE.BufferGeometry, material: THREE.Material, stamps: readonly Stamp[]): THREE.Mesh;
  dispose(mesh: THREE.Mesh): void;
}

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
  face: new THREE.PlaneGeometry(),
  cover: new THREE.CircleGeometry(.5, 16).rotateX(-Math.PI / 2),
  tank: new THREE.CylinderGeometry(.5, .5, 1, 10),
};

const asphalt = 0x3b4146;
const concrete = 0xc9c2b2;
const sand = 0xebd3a4;
const paint = 0xece2c9;
const grass = 0x6f9162;

const nonCastingSurfaces = new Set<Surface>(['asphalt', 'sand', 'grass', 'pool', 'road', 'pavers', 'paint', 'iron', 'neon']);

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

  flat(tint: number, x: number, y: number, z: number, w: number, d: number, surface: Surface, detail = false) {
    this.add('pool', tint, x, y, z, w, 1, d, detail, 0, 0, surface);
  }

  finish(materials: Record<Surface, THREE.Material>, batching?: CityBatching): ChunkData {
    const group = new THREE.Group();
    if (this.models.length) group.add(...this.models);
    const detail = new THREE.Group();
    const color = new THREE.Color();
    group.add(detail);
    for (const [key, batch] of this.batches) {
      const [shape, surface, level] = key.split(':') as [Shape, Surface, string];
      const mesh = batching
        ? batching.mesh(shapes[shape], materials[surface], batch)
        : new THREE.InstancedMesh(shapes[shape], materials[surface], batch.length);
      mesh.castShadow = !nonCastingSurfaces.has(surface);
      mesh.receiveShadow = surface !== 'pool';
      if (mesh instanceof THREE.InstancedMesh) {
        batch.forEach(({ matrix, tint }, i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color.setHex(tint));
        });
        mesh.computeBoundingSphere();
      }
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
  s.add('trunk', 0x626e71, x, 2.9, z, .20, 5.8, .20, true, 0, 0, 'metal');
  s.box(0x3a4549, x, 0.32, z, 0.28, 0.64, 0.28, true, 'metal');
  s.solids.push({ x, y: 2.9, z, w: 0.17, h: 5.8, d: 0.17 });
  s.box(0x465256, x + side * 0.63, 5.62, z, 1.4, 0.13, 0.15, true, 'metal');
  s.box(0x485356, x + side * 1.28, 5.63, z, .62, .17, .38, true, 'metal');
  s.box(0xffe0a8, x + side * 1.28, 5.53, z, .51, .06, .29, true, 'glow');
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
  for (const dz of [-.7, .7]) {
    s.box(0x344349, x, .26, z + dz, .52, .45, .10, true, 'metal');
    s.box(0x344349, x + .31, .70, z + dz, .09, .55, .09, true, 'metal');
    s.box(0x344349, x + .08, .77, z + dz, .53, .06, .08, true, 'metal');
  }
  for (const dx of [-.25, -.08, .09, .26]) s.box(0xa37451, x + dx, .53, z, .15, .065, 1.8, true, 'wood');
  for (const y of [.71, .84, .97]) s.box(0xa37451, x + .31, y, z, .065, .105, 1.8, true, 'wood');
  s.solids.push({ x, y: 0.36, z, w: 0.73, h: 0.72, d: 1.8 });
}

function hydrant(s: Stamps, x: number, z: number) {
  s.add('trunk', 0x9d4939, x, .45, z, .43, .69, .43, true, 0, 0, 'metal');
  s.add('tank', 0xad4b35, x, .72, z, .43, .20, .43, true, 0, 0, 'metal');
  s.add('tank', 0x8d3b2c, x, .41, z, .26, .53, .26, true, 0, Math.PI / 2, 'metal');
  s.add('tank', 0xb55a41, x, .16, z, .49, .12, .49, true, 0, 0, 'metal');
}

function rooftop(s: Stamps, district: District, x: number, z: number, w: number, d: number, h: number, trim: number, seed: number) {
  for (const side of [-1, 1]) {
    s.box(trim, x, h + .49, z + side * (d / 2 + .1), w + .58, .65, .24, false, 'concrete');
    s.box(trim, x + side * (w / 2 + .1), h + .49, z, .24, .65, d, false, 'concrete');
  }
  const vx = x + w * .23, vz = z - d * .18;
  s.box(0x666866, vx, h + .28, vz, 2.6, .26, 1.7, true, 'concrete');
  s.box(0xaeb8b6, vx, h + .84, vz, 2.35, .88, 1.45, true, 'metal');
  s.box(0x41484a, vx, h + .85, vz - .735, 1.76, .54, .025, true, 'metal');
  for (let j = 0; j < 4; j++) s.box(0x858d8b, vx, h + .65 + j * .13, vz - .754, 1.75, .045, .025, true, 'metal');
  s.add('cover', 0x686861, vx, h + 1.286, vz, 1.05, 1, 1.05, true, 0, 0, 'iron');
  const tx = x - w * .27, tz = z + d * .29;
  if (seed > .55 && district !== 'reef') {
    for (const dx of [-.78, .78]) for (const dz of [-.78, .78]) {
      s.box(0x555e61, tx + dx, h + .75, tz + dz, .16, 1.3, .16, true, 'metal');
    }
    s.add('tank', 0x867363, tx, h + 1.92, tz, 2.45, 1.65, 2.45, false, 0, 0, 'metal');
    s.add('tank', 0x655c54, tx, h + 2.76, tz, 2.55, .17, 2.55, false, 0, 0, 'metal');
  } else {
    s.add('trunk', 0x939792, tx, h + 1.55, tz, .18, 2.7, .18, true, 0, 0, 'metal');
    s.box(0x7b8588, tx, h + 2.36, tz, 1.33, .075, .075, true, 'metal');
  }
}

function building(s: Stamps, district: District, x: number, z: number, w: number, d: number, h: number, tint: number, seed: number) {
  const trim = district === 'prism' ? 0xb7c6c8 : 0xf4e3c8;
  const wallSurface: Surface = district === 'prism' ? 'facade' : district === 'ember' ? 'concrete' : 'solid';
  const trimSurface: Surface = district === 'prism' ? 'metal' : 'concrete';

  // Concrete foundation apron
  s.box(0x9a998e, x + 1.3, 0.087, z + 1, w + 2.4, 0.035, d + 2.8, false, 'concrete');
  s.solids.push({ x, y: .09 + h / 2, z, w, h, d });
  const groundFloor = district === 'prism' || district === 'reef' ? 3.2 : 0;
  const wallY = .09 + (h + groundFloor) / 2;
  const wallH = h - groundFloor;
  const faces = [
    [x, z + d / 2, w, 0], [x + w / 2, z, d, Math.PI / 2],
    [x, z - d / 2, w, Math.PI], [x - w / 2, z, d, -Math.PI / 2],
  ];
  for (const [cx, cz, width, turn] of faces) {
    s.add('face', tint, cx, wallY, cz, width, wallH, 1 + seed * 4, false, turn, 0, district);
    if (groundFloor) {
      s.add('face', trim, cx, .09 + groundFloor / 2, cz, width, groundFloor, 1 + seed * 4, false, turn, 0, 'lobby');
      if (seed > .35) {
        s.add('face', seed < .63 ? 0xff45ad : 0x46e7ff,
          cx + Math.sin(turn) * .055, 2.96, cz + Math.cos(turn) * .055, width * .67, .09, 1, false, turn, 0, 'neon');
      }
    }
  }

  // Subtle architectural base plinth
  s.box(0x8c8a82, x, 0.42, z, w + 0.16, 0.66, d + 0.16, false, 'concrete');

  if (district === 'lago') {
    s.add('peak', seed > 0.5 ? 0xb4694f : 0x7a6d68, x, h + 1.15, z, w + 1, 2.5, d + 1, false, Math.PI / 4, 0, 'solid');
    s.box(trim, x, h + 0.03, z, w + 0.65, 0.22, d + 0.65, false, 'concrete');
  } else {
    s.box(trim, x, h + 0.05, z, w + 0.72, 0.42, d + 0.72, false, trimSurface);
    s.box(tint, x - w * 0.12, h + 0.93, z + d * 0.1, w * 0.51, 1.54, d * 0.41, false, wallSurface);
    rooftop(s, district, x, z, w, d, h, trim, seed);
    if (district === 'prism' && h > 36) {
      s.box(0x6d848e, x - w * 0.12, h + 2.2, z + d * 0.1, w * 0.4, 1.3, d * 0.32, false, 'metal');
      if (seed > 0.65) {
        s.add('trunk', 0x7b8d94, x - w * 0.12, h + 5.5, z + d * 0.1, 0.32, 6.2, 0.32, false, 0, 0, 'metal');
        s.box(0xff5240, x - w * 0.12, h + 8.75, z + d * 0.1, 0.34, 0.34, 0.34, false, 'glow');
      }
    }
    if (district === 'reef') {
      const accent = seed > 0.5 ? 0xe4746a : 0x4da09a;
      s.box(accent, x, h - .48, z, w + .38, .47, d + .38, false, 'metal');
      s.solid(accent, x + w / 2 + 0.8, 2.8, z, 2, 0.28, d * 0.89, 'metal');
      s.solid(trim, x + w / 2 + 0.81, 2.63, z, 1.96, 0.12, d * 0.89, 'concrete');
      s.box(accent, x - w / 2 - .53, 3.09, z, 1.18, .25, d * .9, false, 'metal');
      s.box(trim, x - w / 2 - .52, 2.92, z, 1.15, .09, d * .9, false, 'concrete');
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        s.box(trim, x + dx * (w / 2 - .22), .09 + h / 2, z + dz * (d / 2 - .22), .52, h, .52, false, 'concrete');
      }
    }
  }

  if (district === 'prism') {
    s.box(trim, x, .1 + groundFloor, z, w + .30, .35, d + .30, false, 'metal');
  } else if (district === 'ember' || district === 'lago') {
    const door = district === 'ember' ? 4.15 : 1.25;
    s.box(0x494d49, x + w / 2 + .035, 1.34, z, .12, 2.52, door, true, 'metal');
    s.box(trim, x + w / 2 + .05, 2.62, z, .24, .18, door + .2, true, 'concrete');
  }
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
  s.flat(0xe0cbb3, x + 42.8, .08, z + 32, 6.1, 64, 'pavers');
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

function roadMarkings(s: Stamps, x: number, z: number, coast: boolean) {
  const centerline = 0xe9af4f;
  for (const offset of [25, 36, 47, 58]) {
    s.flat(centerline, x + 6, .01, z + offset, .16, 5.8, 'paint');
    if (!coast || offset <= 36) {
      const end = coast ? Math.min(36, offset + 2.9) : offset + 2.9;
      s.flat(centerline, x + (offset - 2.9 + end) / 2, .01, z + 6, end - offset + 2.9, .16, 'paint');
    }
  }
  for (const side of [-1, 1]) {
    s.flat(paint, x + 6 + side * 4.97, .009, z + 38, .13, 49, 'paint');
    s.flat(paint, x + (coast ? 24 : 38), .009, z + 6 + side * 4.97, coast ? 23 : 49, .13, 'paint');
  }
  for (let i = 0; i < 8; i++) {
    const offset = 1.48 + i * 1.29;
    s.flat(paint, x + offset, .013, z + 14.1, .59, 2.65, 'paint');
    s.flat(paint, x + 14.1, .013, z + offset, 2.65, .59, 'paint');
    if (z > -CITY_EDGE) s.flat(paint, x + offset, .013, z - 2.1, .59, 2.65, 'paint');
    if (x > -CITY_EDGE) s.flat(paint, x - 2.1, .013, z + offset, 2.65, .59, 'paint');
  }
  s.flat(paint, x + 9.08, .013, z + 17.2, 4.95, .32, 'paint');
  s.flat(paint, x + 17.2, .013, z + 2.92, .32, 4.95, 'paint');
  if (z > -CITY_EDGE) s.flat(paint, x + 2.92, .013, z - 5.2, 4.95, .32, 'paint');
  if (x > -CITY_EDGE) s.flat(paint, x - 5.2, .013, z + 9.08, .32, 4.95, 'paint');
  s.add('cover', 0x726e66, x + 8.1, .007, z + 33.5, .94, 1, .94, true, 0, 0, 'iron');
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
  s.flat(asphalt, x + 6, .002, z + 38, 12, 52, 'road');
  s.flat(asphalt, x + (coast ? 18 : 32), .002, z + 6, coast ? 36 : TILE, 12, 'road');
  roadMarkings(s, x, z, coast);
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
  for (const side of [0, 1]) {
    const curb = 0xcac6b9;
    const pavers = district === 'reef' ? 0xccb198 : 0xc6c2b9;
    s.box(curb, x + 12.17 + side * (lot - .34), .047, z + 38, .34, .15, 52, false, 'concrete');
    s.box(curb, x + 12 + lot / 2, .047, z + 12.17 + side * 51.66, lot - .68, .15, .34, false, 'concrete');
    s.flat(pavers, x + 13.67 + side * (lot - 3.34), .093, z + 38, 2.66, 51.32, 'pavers');
    s.flat(pavers, x + 12 + lot / 2, .093, z + 13.67 + side * 48.66, lot - 6, 2.66, 'pavers');
  }
  if (z > -CITY_EDGE) stopSign(s, x - 1.3, z - 3, Math.PI);
  if (x > -CITY_EDGE) stopSign(s, x - 3, z + 13.2, -Math.PI / 2);
  if (z < CITY_EDGE - TILE) stopSign(s, x + 13.4, z + 15.6, 0);
  if (!coast) stopSign(s, x + 15.6, z - 1.3, Math.PI / 2);
  streetlight(s, x + 13.16, z + 15, -1);
  streetlight(s, x + 13.16, z + 46, -1);
  hydrant(s, x + 12.75, z + 19.2);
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
  fogNear: number;
  fogFar: number;
};

type ClockLook = { hour: number; day: number; wetness: number };

function wallMaterial(style: District | 'lobby', windows: { value: number }, nightSeed: { value: number }, nodes?: SceneMaterials) {
  const maps = wallTextures(style);
  const material = new THREE.MeshStandardMaterial({
    name: style,
    map: maps?.map ?? null,
    normalMap: maps?.normalMap ?? null,
    roughnessMap: maps?.roughnessMap ?? null,
    emissiveMap: maps?.emissiveMap ?? null,
    emissive: 0xffead3,
    emissiveIntensity: 0,
    metalness: .38,
    envMapIntensity: 1.2,
    shadowSide: THREE.FrontSide,
  });
  if (nodes) return nodes.facade(material, style, windows, nightSeed);
  material.onBeforeCompile = shader => {
    shader.uniforms.duskWindowLights = windows;
    shader.uniforms.windowNight = nightSeed;
    shader.uniforms.baySize = { value: new THREE.Vector2(style === 'lobby' ? 3.2 : style === 'lago' ? 3.9 : 2.65, style === 'lobby' ? 3.2 : style === 'lago' ? 4.8 : 3.35) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 baySize;\nvarying vec4 vWindowKey;')
      .replace('#include <uv_vertex>', `
        #include <uv_vertex>
        #ifdef USE_INSTANCING
          vec2 meters = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
          float phase = floor(length(instanceMatrix[2].xyz) * 7.0);
          vec2 bays = max(vec2(1.0), floor(meters / baySize + 0.5));
          vec2 atlas = 0.25 * (uv * bays + vec2(phase, floor(phase * 0.71)));
          vWindowKey = vec4(atlas, instanceMatrix[3].xz + vec2(phase, instanceMatrix[3].y));
          #ifdef USE_MAP
            vMapUv = atlas;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = atlas;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = atlas;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = atlas;
          #endif
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vWindowKey;\nuniform float duskWindowLights, windowNight;')
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        #ifdef USE_EMISSIVEMAP
          vec2 pane = floor(vWindowKey.xy * 4.0) + vWindowKey.zw * 3.17 + windowNight;
          float occupancy = fract(sin(dot(pane, vec2(12.9898, 78.233))) * 43758.5453);
          totalEmissiveRadiance *= step(.18, occupancy) * smoothstep(occupancy * .47, occupancy * .47 + .28, duskWindowLights);
        #endif
      `)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        #if defined(USE_COLOR) && defined(USE_ROUGHNESSMAP)
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, texelRoughness.b);
        #elif defined(USE_COLOR)
          diffuseColor.rgb *= vColor.rgb;
        #endif
      `)
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        #ifdef USE_ROUGHNESSMAP
          metalnessFactor *= mix(0.08, 1.0, texelRoughness.r);
        #endif
      `);
  };
  return material;
}

function streetMaterial(kind: StreetSurface, period?: number, wetness?: { value: number }, nodes?: SceneMaterials) {
  const maps = streetTextures(kind);
  const material = new THREE.MeshStandardMaterial({
    name: kind,
    map: maps?.map ?? null,
    normalMap: maps?.normalMap ?? null,
    roughnessMap: maps?.roughnessMap ?? null,
    metalness: kind === 'iron' ? .43 : .02,
    normalScale: new THREE.Vector2(.7, .7),
  });
  if (period !== undefined) {
    if (nodes) return nodes.street(material, period, wetness);
    material.customProgramCacheKey = () => `street:${kind}:${period}:${wetness ? 'wet' : 'dry'}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.surfacePeriod = { value: period };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float surfacePeriod;')
        .replace('#include <uv_vertex>', `
          #include <uv_vertex>
          #ifdef USE_INSTANCING
            vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
            vec2 surfaceUv = vec2(p.x, -p.z) / surfacePeriod;
            #ifdef USE_MAP
              vMapUv = surfaceUv;
            #endif
            #ifdef USE_NORMALMAP
              vNormalMapUv = surfaceUv;
            #endif
            #ifdef USE_ROUGHNESSMAP
              vRoughnessMapUv = surfaceUv;
            #endif
          #endif
        `);
      if (wetness) {
        shader.uniforms.roadWetness = wetness;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWetRoad;')
          .replace('vec2 surfaceUv =', 'vWetRoad = p.xz; vec2 surfaceUv =');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWetRoad;\nuniform float roadWetness;')
          .replace('#include <roughnessmap_fragment>', `
            #include <roughnessmap_fragment>
            float puddles = 0.0;
            if (roadWetness > .01) {
              vec2 wetCell = vWetRoad * vec2(.63, .9);
              float basin = .50 + .22 * sin(wetCell.x + 1.5 * cos(wetCell.y))
                + .19 * sin(wetCell.y * .83 + wetCell.x * .43) + .09 * sin(wetCell.x * 3.1 - wetCell.y * 2.6);
              puddles = smoothstep(.68, .77, basin + (roadWetness - 1.0) * .56) * roadWetness;
              diffuseColor.rgb *= 1.0 - .28 * roadWetness - .24 * puddles;
              roughnessFactor = mix(roughnessFactor, .21, roadWetness * .73);
              roughnessFactor = mix(roughnessFactor, .045, puddles);
            }
          `)
          .replace('#include <metalnessmap_fragment>', `
            #include <metalnessmap_fragment>
            metalnessFactor = mix(metalnessFactor, .52, puddles);
          `);
      }
    };
  }
  return material;
}

export class City {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, ChunkData>();
  private readonly materials: Record<Surface, THREE.Material>;
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly windows = { value: 0 };
  private readonly nightSeed = { value: 0 };
  private readonly wetness = { value: 0 };
  private readonly wallMaterials: Record<District | 'lobby', FacadeMaterial>;
  private readonly neonMat = new THREE.MeshBasicMaterial();
  private readonly glowMat: THREE.MeshStandardMaterial;
  private readonly poolMat: THREE.MeshBasicMaterial;
  private readonly ocean: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
  private readonly oceanUniforms: THREE.ShaderMaterial['uniforms'];
  private readonly batching?: CityBatching;

  constructor(nodes?: SceneMaterials, batching?: CityBatching) {
    this.batching = batching;
    this.wallMaterials = {
      prism: wallMaterial('prism', this.windows, this.nightSeed, nodes),
      reef: wallMaterial('reef', this.windows, this.nightSeed, nodes),
      ember: wallMaterial('ember', this.windows, this.nightSeed, nodes),
      lago: wallMaterial('lago', this.windows, this.nightSeed, nodes),
      lobby: wallMaterial('lobby', this.windows, this.nightSeed, nodes),
    };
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
      neon: this.neonMat,
      pool: this.poolMat,
      ...this.wallMaterials,
      road: streetMaterial('road', 9.8, this.wetness, nodes),
      pavers: streetMaterial('pavers', 3.2, undefined, nodes),
      paint: streetMaterial('paint', 2.8, undefined, nodes),
      iron: streetMaterial('iron'),
    };
    if (batching) {
      for (const name of Object.keys(this.materials) as Surface[]) {
        this.materials[name] = batching.material(this.materials[name]);
      }
      this.glassMat = this.materials.glass as THREE.MeshPhysicalMaterial;
      this.glowMat = this.materials.glow as THREE.MeshStandardMaterial;
      this.neonMat = this.materials.neon as THREE.MeshBasicMaterial;
      this.poolMat = this.materials.pool as THREE.MeshBasicMaterial;
    }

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
          uFogRange: { value: new THREE.Vector2(128, 490) },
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
          uniform vec2 uFogRange;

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
            float fogFactor = smoothstep(uFogRange.x, uFogRange.y, dist);
            color = mix(color, uFogColor, fogFactor);

            gl_FragColor = vec4(color, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    const legacyOcean = this.ocean.material as THREE.ShaderMaterial;
    this.oceanUniforms = legacyOcean.uniforms;
    if (nodes) {
      this.ocean.material = nodes.ocean(legacyOcean);
      legacyOcean.dispose();
    }
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.set(2030, -0.22, 0);
    this.group.add(base, this.ocean);
  }

  update(x: number, z: number, seconds: number, sunlight: number, sky?: SkyState, clock?: ClockLook) {
    const uniforms = this.oceanUniforms;
    uniforms.uTime.value = seconds;
    uniforms.uLight.value = 0.16 + sunlight * 0.84;
    if (sky) {
      uniforms.uSunDir.value.copy(sky.sunDirection);
      uniforms.uSunColor.value.copy(sky.sunColor);
      uniforms.uHorizon.value.copy(sky.horizon);
      uniforms.uZenith.value.copy(sky.zenith);
      uniforms.uFogColor.value.copy(sky.fogColor);
      uniforms.uFogRange.value.set(sky.fogNear, sky.fogFar);
    }

    const night = clock ? duskLights(clock.hour) : Math.max(0, 1 - sunlight * 1.45);
    this.windows.value = night;
    this.nightSeed.value = clock ? clock.day - Number(clock.hour < 12) : 0;
    this.wetness.value = clock?.wetness ?? 0;
    this.neonMat.color.setScalar(.045 + night * 2.7);
    this.glassMat.emissiveIntensity = night * 1.15;
    for (const wall of Object.values(this.wallMaterials)) wall.emissiveIntensity = night * 1.38;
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
        chunk = s.finish(this.materials, this.batching);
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
        else if (obj instanceof THREE.Mesh) this.batching?.dispose(obj);
      });
      this.chunks.delete(key);
    }
  }

  collisionChunks(): ReadonlyMap<string, ChunkData> {
    return this.chunks;
  }
}
