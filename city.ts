import * as THREE from 'three';
import { airportScenery, landingPad } from './aviation-scenery.ts';
import { airportTile, padOnTile } from './aviation-sites.ts';
import { CHUNK, CITY_EDGE, COAST, TILE, chunkWindow, districtAt, districts, type District } from './districts.ts';

type Shape = 'box' | 'trunk' | 'leaf' | 'round' | 'peak' | 'sign';
type Surface = 'solid' | 'glass' | 'glow';
export type SolidBox = { x: number; y: number; z: number; w: number; h: number; d: number };
type Stamp = { matrix: THREE.Matrix4; tint: number };
type ChunkData = { group: THREE.Group; detail: THREE.Group; solids: SolidBox[] };

const shapes: Record<Shape, THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(),
  trunk: new THREE.CylinderGeometry(.36, .5, 1, 5),
  leaf: new THREE.OctahedronGeometry(.7),
  round: new THREE.IcosahedronGeometry(.6, 1),
  peak: new THREE.ConeGeometry(.72, 1, 4),
  sign: new THREE.CircleGeometry(.5, 8, Math.PI / 8),
};
const asphalt = 0x4e595f;
const concrete = 0xcfc7b4;
const sand = 0xf0d69d;
const paint = 0xe8dbb3;
const grass = 0x86a47d;

function rng(x: number, z: number) {
  let n = (Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) >>> 0;
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

class Stamps {
  readonly solids: SolidBox[] = [];
  private readonly batches = new Map<string, Stamp[]>();
  private readonly object = new THREE.Object3D();

  add(shape: Shape, tint: number, x: number, y: number, z: number, w: number, h: number, d: number, detail = false, turn = 0, tilt = 0, surface: Surface = 'solid') {
    const key = [shape, surface, detail ? 'detail' : 'base'].join(':');
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, batch = []);
    this.object.position.set(x, y, z);
    this.object.scale.set(w, h, d);
    this.object.rotation.set(0, turn, tilt, 'YXZ');
    this.object.updateMatrix();
    batch.push({ matrix: this.object.matrix.clone(), tint });
  }

  box(tint: number, x: number, y: number, z: number, w: number, h: number, d: number, detail = false, surface: Surface = 'solid') {
    this.add('box', tint, x, y, z, w, h, d, detail, 0, 0, surface);
  }

  solid(tint: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.box(tint, x, y, z, w, h, d);
    this.solids.push({ x, y, z, w, h, d });
  }

  finish(materials: Record<Surface, THREE.Material>): ChunkData {
    const group = new THREE.Group();
    const detail = new THREE.Group();
    const color = new THREE.Color();
    group.add(detail);
    for (const [key, batch] of this.batches) {
      const [shape, surface, level] = key.split(':') as [Shape, Surface, string];
      const mesh = new THREE.InstancedMesh(shapes[shape], materials[surface], batch.length);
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
  s.box(0xa9aa80, x, .088, z, 2.55, .04, 2.55, true);
  s.add('trunk', 0x876f57, x, h * .47, z, .58, h * .94, .58);
  s.solids.push({ x, y: h * .47, z, w: .52, h: h * .94, d: .52 });
  const colors = [0x398b69, 0x4a9b61, 0x65a36a];
  for (let i = 0; i < 6; i++) {
    const a = turn + i * Math.PI / 3;
    s.add('leaf', colors[i % 3], x + Math.cos(a) * h * .22, h * (.99 + (i % 2) * .035), z - Math.sin(a) * h * .22,
      h * .65, h * .14, h * .25, false, a, i % 2 ? -.2 : -.36);
  }
}

function tree(s: Stamps, x: number, z: number, h: number) {
  s.add('trunk', 0x796d51, x, h * .32, z, .55, h * .64, .55);
  s.solids.push({ x, y: h * .32, z, w: .49, h: h * .64, d: .49 });
  s.add('round', 0x408884, x, h * .76, z, h * .95, h * .94, h * .91);
  s.add('round', 0x60a37c, x + h * .25, h * .94, z, h * .66, h * .7, h * .7);
}

function streetlight(s: Stamps, x: number, z: number, side: number) {
  s.box(0x58696b, x, 2.9, z, .17, 5.8, .17, true);
  s.solids.push({ x, y: 2.9, z, w: .17, h: 5.8, d: .17 });
  s.box(0x58696b, x + side * .63, 5.58, z, 1.4, .17, .19, true);
  s.box(0xffd28b, x + side * 1.22, 5.48, z, .5, .11, .31, true, 'glow');
}

function stopSign(s: Stamps, x: number, z: number, facing: number) {
  const nx = Math.sin(facing);
  const nz = Math.cos(facing);
  s.box(0x58696b, x, 1.14, z, .095, 2.28, .095, true);
  s.add('sign', 0xffedda, x + nx * .058, 2.15, z + nz * .058, .74, .74, 1, true, facing);
  s.add('sign', 0xc64e4b, x + nx * .069, 2.15, z + nz * .069, .65, .65, 1, true, facing);
  s.add('box', 0xffedda, x + nx * .081, 2.15, z + nz * .081, .35, .065, .018, true, facing);
}

function bench(s: Stamps, x: number, z: number) {
  for (const dz of [-.7, .7]) s.box(0x435b61, x, .26, z + dz, .52, .45, .12, true);
  s.box(0xa36f53, x, .53, z, .73, .13, 1.8, true);
  s.box(0xa36f53, x + .31, .84, z, .12, .36, 1.8, true);
  s.solids.push({ x, y: .36, z, w: .73, h: .72, d: 1.8 });
}

function building(s: Stamps, district: District, x: number, z: number, w: number, d: number, h: number, tint: number, seed: number) {
  const glass = district === 'prism' ? 0x305568 : 0x3e626c;
  const trim = district === 'prism' ? 0xa9bfba : 0xf7e0bd;
  s.box(0x8d9582, x + 1.3, .087, z + 1, w + 2.4, .035, d + 2.8);
  s.solid(tint, x, .09 + h / 2, z, w, h, d);
  if (district === 'lago') {
    s.add('peak', seed > .5 ? 0xb47764 : 0x756e6e, x, h + 1.15, z, w + 1, 2.5, d + 1, false, Math.PI / 4);
    s.box(trim, x, h + .03, z, w + .65, .22, d + .65);
  } else {
    s.box(trim, x, h + .05, z, w + .7, .39, d + .7);
    s.box(tint, x - w * .12, h + .93, z + d * .1, w * .51, 1.54, d * .41);
    if (district === 'prism' && h > 36) {
      s.box(0x68828a, x - w * .12, h + 2.2, z + d * .1, w * .4, 1.3, d * .32);
      if (seed > .65) s.add('trunk', 0x60777d, x - w * .12, h + 5.5, z + d * .1, .34, 6.2, .34);
    }
    if (district === 'reef') {
      const accent = seed > .5 ? 0xec7d75 : 0x58a7a1;
      s.box(accent, x, h * .75, z, w + .28, .21, d + .28);
      s.solid(accent, x + w / 2 + .8, 2.8, z, 2, .28, d * .89);
      s.solid(trim, x + w / 2 + .81, 2.63, z, 1.96, .12, d * .89);
    }
  }
  const floors = Math.max(1, Math.floor((h - 1.3) / 3.35));
  for (let floor = 0; floor < floors; floor++) {
    const y = 2.07 + floor * 3.35;
    const lit = (floor + Math.floor(seed * 9)) % 4 === 0;
    const surf = lit ? 'glass' : 'solid';
    const color = lit ? 0x547e81 : glass;
    const near = h < 13;
    if (!near) {
      s.box(color, x, y, z, w + .12, .93, d * .84, floor % 2 === 0, surf);
      s.box(color, x, y, z, w * .84, .93, d + .12, floor % 2 === 0, surf);
    } else {
      for (const side of [-1, 1]) {
        for (const factor of [-.27, 0, .27]) {
          s.box(color, x + w * factor, y, z + side * (d / 2), w * .123, 1.09, .16, true, surf);
          s.box(color, x + side * (w / 2), y, z + d * factor, .16, 1.09, d * .135, true, surf);
        }
      }
    }
  }
  s.box(0x405e61, x + w / 2 + .07, 1.25, z, .16, 2.3, district === 'ember' ? 4 : 2.04, true);
}

function waterfront(s: Stamps, x: number, z: number, random: () => number) {
  if (x >= 448) {
    s.box(sand, 455, -.29, z + 32, 14, .28, 64);
    s.box(0xe3c38c, 462, -.31, z + 32, 7, .18, 64);
    return;
  }
  s.box(sand, x + 44, -.14, z + 32, 40, .24, 64);
  s.box(0xe8c9a6, x + 42.8, .019, z + 32, 6.1, .12, 64);
  s.box(0xc68b77, x + 45.9, .038, z + 32, .32, .12, 64);
  for (const offset of [14, 36, 56]) {
    palm(s, x + 39, z + offset, 6.6 + random() * 2.1, random() * Math.PI);
    bench(s, x + 44.7, z + offset + 4);
    streetlight(s, x + 40, z + offset + 7, 1);
  }
  if (Math.floor(z / TILE) % 3 === 0) {
    s.add('trunk', 0x927c68, x + 57, 1.2, z + 44, .15, 2.4, .15, true);
    s.add('peak', 0xe68d73, x + 57, 2.2, z + 44, 3.2, 1.05, 3.2, false, .64);
    s.add('trunk', 0x8e7a6a, x + 53, 1.02, z + 18, .13, 2.04, .13, true);
    s.add('peak', 0x72ada3, x + 53, 1.9, z + 18, 2.75, .9, 2.75);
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
  s.box(asphalt, x + 6, -.058, z + 38, 12, .12, 52);
  s.box(asphalt, x + (coast ? 18 : 32), -.058, z + 6, coast ? 36 : TILE, .12, 12);
  const pad = padOnTile(x, z);
  if (pad) {
    s.box(coast ? sand : grass, x + 12 + lot / 2, .012, z + 38, lot, .04, 52);
    landingPad(s, pad.x, pad.z);
    return;
  }
  s.solid(concrete, x + 12 + lot / 2, -.03, z + 38, lot, .24, 52);
  const ground = district === 'ember' ? 0xa8a69a : district === 'reef' ? 0xe0c8a4 : grass;
  s.box(ground, x + 15 + (lot - 6) / 2, .035, z + 38, lot - 6, .12, 46);
  s.box(0xe0d5be, x + 12.17, .026, z + 38, .34, .14, 52);
  s.box(0xe0d5be, x + 12 + lot / 2, .026, z + 12.18, lot, .14, .36);
  for (const offset of [22, 37, 52]) {
    s.box(paint, x + 6, .011, z + offset, .22, .018, 4.6);
    if (!coast || offset === 22) s.box(paint, x + offset, .011, z + 6, 4.6, .018, .22);
  }
  for (let stripe = 0; stripe < 6; stripe++) {
    s.box(0xf0e4d1, x + 1.9 + stripe * 1.62, .012, z + 12.8, .72, .016, 2.2, true);
    s.box(0xf0e4d1, x + 12.8, .012, z + 1.9 + stripe * 1.62, 2.2, .016, .72, true);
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
      s.solid([0xa55f4c, 0x648888, 0xd5a058][i], cx, 1.42, z + 52, 8.8, 2.68, 3.4);
      for (let rib = -3; rib <= 3; rib++) s.box(0xbfa48c, cx + rib * 1.1, 1.43, z + 53.71, .105, 2.48, .08, true);
    }
    if ((x + z) % 192 === 0) {
      s.box(0xe4a254, x + 54, 10, z + 52, 1.2, 20, 1.2);
      s.box(0xe4a254, x + 46, 20, z + 52, 18, 1.15, 1.15);
      s.box(0x737266, x + 39, 16.5, z + 52, .14, 6.8, .14, true);
    }
  } else if (district === 'lago') {
    for (const dx of [25, 48]) {
      building(s, district, x + dx, z + 38 + random() * 6, 13.7, 16.7, 4.4 + random() * 2.8, tint(), random());
      tree(s, x + dx + 4.2, z + 22, 4.5 + random() * 2);
      s.box(0xd1c6ae, x + dx - 2, .101, z + 18.4, 2.2, .023, 10.2);
    }
  } else {
    const dx = coast ? 24 : 31;
    building(s, district, x + dx, z + 34, coast ? 14 : 24, 25, 8 + random() * (coast ? 7 : 15), tint(), random());
    if (!coast) building(s, district, x + 51, z + 43, 13, 23, 7 + random() * 9, tint(), random());
    palm(s, x + dx + 4, z + 53, 5.6, random() * Math.PI);
    if (!coast) palm(s, x + 52, z + 20, 7.4, random() * Math.PI);
  }
}

export class City {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, ChunkData>();
  private readonly materials = {
    solid: new THREE.MeshLambertMaterial(),
    glass: new THREE.MeshLambertMaterial({ emissive: 0xffb674, emissiveIntensity: 0 }),
    glow: new THREE.MeshLambertMaterial({ emissive: 0xffb674, emissiveIntensity: 0 }),
  };
  private readonly ocean: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor() {
    const base = new THREE.Mesh(new THREE.PlaneGeometry(COAST + CITY_EDGE, CITY_EDGE * 2), new THREE.MeshLambertMaterial({ color: 0xaaa995 }));
    base.rotation.x = -Math.PI / 2;
    base.position.set((COAST - CITY_EDGE) / 2, -.17, 0);
    const geometry = new THREE.PlaneGeometry(3200, 3900);
    this.ocean = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLight: { value: 1 } },
      vertexShader: `
        varying vec2 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.)).xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 vWorld;
        uniform float uTime;
        uniform float uLight;
        void main() {
          vec2 p = vWorld;
          float surf = p.x - 459. + sin(p.y * .09) * .42;
          float nearShore = 1. - smoothstep(3., 63., surf);
          float wave = sin(surf * 1.42 + uTime * 1.2 + .35 * sin(p.y * .42));
          float swell = sin(p.x * .26 + p.y * .47 + uTime * .73) * sin(p.y * .11 - uTime * .38);
          vec3 color = mix(vec3(.025,.29,.42), vec3(.075,.57,.56), nearShore);
          color += .045 * swell + .24 * smoothstep(.81, 1., wave) * nearShore * smoothstep(-1., 4., surf);
          color = mix(vec3(.016,.052,.10), color, uLight);
          gl_FragColor = vec4(color, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.set(2030, -.22, 0);
    this.group.add(base, this.ocean);
  }

  update(x: number, z: number, seconds: number, sunlight: number) {
    this.ocean.material.uniforms.uTime.value = seconds;
    this.ocean.material.uniforms.uLight.value = .18 + sunlight * .82;
    this.materials.glass.emissiveIntensity = .39 * (1 - sunlight);
    this.materials.glow.emissiveIntensity = .8 * (1 - sunlight);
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
      chunk.detail.visible = dx * dx + dz * dz < 155 * 155;
    }
    for (const [key, chunk] of this.chunks) {
      if (current.has(key)) continue;
      this.group.remove(chunk.group);
      chunk.group.traverse(obj => { if (obj instanceof THREE.InstancedMesh) obj.dispose(); });
      this.chunks.delete(key);
    }
  }

  collisionChunks(): ReadonlyMap<string, ChunkData> {
    return this.chunks;
  }
}
