import * as THREE from 'three';
import { enamel, glazing, loft, quad, VehicleParts, type Vertex } from './vehicle-geometry.ts';
import { wheelRimTexture } from './textures.ts';

const rubber = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: .87 });
const dark = new THREE.MeshStandardMaterial({ color: 0x20292e, roughness: .53, metalness: .26 });
const bright = new THREE.MeshStandardMaterial({ color: 0xc9d1d5, roughness: .23, metalness: .74, envMapIntensity: 1.5 });
const bearing = new THREE.MeshStandardMaterial({ color: 0x60696e, roughness: .47, metalness: .5 });
const alloy = new THREE.MeshStandardMaterial({
  color: 0xcbd2d6, map: wheelRimTexture() ?? null, roughness: .32, metalness: .65, envMapIntensity: 1.4,
});
const white = new THREE.MeshStandardMaterial({ color: 0xe4e7dd, roughness: .54 });
const lamp = (color: number, emissive: number, emissiveIntensity: number) =>
  new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness: .2 });
const head = lamp(0xf1f9ff, 0xe9f5ff, .66);
const tail = lamp(0xb31928, 0xe62028, .55);
const amber = lamp(0xde751a, 0xff911a, .32);
const navy = enamel(0x243947);

type Style = 'coupe' | 'wagon' | 'compact';
const design = {
  coupe: { hood: .235, rear: .24, baseFront: .178, roofFront: .063, baseBack: -.337, roofBack: -.217, side: .79, roof: .635, doors: 1 },
  wagon: { hood: .274, rear: .275, baseFront: .221, roofFront: .078, baseBack: -.458, roofBack: -.416, side: .84, roof: .725, doors: 2 },
  compact: { hood: .259, rear: .255, baseFront: .246, roofFront: .093, baseBack: -.425, roofBack: -.327, side: .835, roof: .665, doors: 2 },
} satisfies Record<Style, Record<string, number>>;

const tire = new THREE.LatheGeometry([
  [.19, -.125], [.248, -.132], [.287, -.123], [.304, -.104], [.319, -.072],
  [.320, .072], [.304, .104], [.287, .123], [.248, .132], [.19, .125],
].map(([radius, width]) => new THREE.Vector2(radius, width)), 24).rotateZ(-Math.PI / 2);
const hub = new THREE.CylinderGeometry(.198, .198, .234, 20).rotateZ(Math.PI / 2);
const rimProfile = new THREE.LatheGeometry([
  [.025, .127], [.055, .129], [.07, .117], [.173, .114], [.18, .123], [.185, .138], [.202, .138], [.21, .121]
].map(([radius, width]) => new THREE.Vector2(radius, width)), 20).rotateZ(-Math.PI / 2);
const rimFace = new THREE.CircleGeometry(.175, 20).rotateY(Math.PI / 2).translate(.118, 0, 0);

function makeWheel() {
  const group = new THREE.Group();
  const parts = new VehicleParts();
  parts.add(rubber, tire);
  parts.add(bearing, hub);
  for (let i = 0; i < 5; i++) {
    const angle = i / 5 * Math.PI * 2;
    parts.box(bright, [.126, Math.cos(angle) * .119, Math.sin(angle) * .119], [.015, .125, .023], [angle - .18, 0, 0]);
  }
  parts.add(bright, rimProfile);
  const cap = new THREE.Mesh(rimFace, alloy);
  const meshes = parts.meshes(false);
  meshes[0].castShadow = true;
  group.add(...meshes, cap);
  return group;
}
const wheelTemplate = makeWheel();
export function carWheel(side: number) {
  const group = new THREE.Group();
  const wheel = wheelTemplate.clone();
  wheel.rotation.y = side < 0 ? Math.PI : 0;
  group.add(wheel);
  return group;
}

export function greenhouseSections(style: Style, half: number, length: number, roofY: number) {
  const f = design[style];
  return [
    [half * f.side, f.rear - .012, f.baseBack, f.baseFront],
    [half * f.roof, roofY - .047, f.roofBack, f.roofFront],
    [half * f.roof * .95, roofY, f.roofBack + .013, f.roofFront - .013],
  ].map(([x, y, back, front]): Vertex[] => [[-x, y, back * length], [-x, y, front * length],
    [x, y, front * length], [x, y, back * length]]);
}

function greenhouse(parts: VehicleParts, paint: THREE.Material, style: Style, half: number, length: number, roofY: number) {
  const [base, shoulder, roof] = greenhouseSections(style, half, length, roofY);
  const point = (edge: number, u: number, v: number): Vertex => {
    const next = (edge + 1) % 4;
    return [0, 1, 2].map(k => THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(base[edge][k], base[next][k], u),
      THREE.MathUtils.lerp(shoulder[edge][k], shoulder[next][k], u), v)) as unknown as Vertex;
  };
  const band = (finish: THREE.Material, edge: number, left: number, right: number, low: number, high: number) =>
    parts.add(finish, quad(point(edge, left, low), point(edge, right, low), point(edge, right, high), point(edge, left, high)));
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    parts.add(paint, quad(shoulder[i], shoulder[n], roof[n], roof[i]));
    band(dark, i, 0, 1, 0, .085);
    band(paint, i, 0, 1, .94, 1);
    const side = i % 2 === 0;
    const pillar = i === 0 ? .48 : .52;
    const seams = side ? [0, .092, pillar - .035, pillar + .035, .921, 1] : [0, .031, .969, 1];
    for (let j = 1; j < seams.length; j++)
      band(j % 2 ? paint : glazing, i, seams[j - 1], seams[j], .085, .94);
  }
  parts.add(paint, quad(roof[0], roof[1], roof[2], roof[3]));
}

function shell(style: Style, w: number, d: number) {
  const f = design[style];
  const profile = [
    [-.5, .76, .073], [-.484, .925, f.rear - .08], [-.446, .985, f.rear - .016],
    [-.34, 1, f.rear], [-.16, .97, f.rear - .009], [.14, .963, f.hood + .01],
    [.29, 1, f.hood], [.38, .991, f.hood - .021], [.454, .962, f.hood - .052],
    [.49, .862, .126], [.5, .753, .082],
  ];
  const arches = [-.31 * d, .31 * d];
  const radius = .388;
  const stations = new Set(profile.map(([z]) => z * d));
  for (const center of arches)
    for (let i = 0; i <= 12; i++) stations.add(center + radius * (i / 6 - 1));
  return loft([...stations].sort((a, b) => a - b).map((z): Vertex[] => {
    const next = Math.max(1, profile.findIndex(([s]) => s * d >= z));
    const [z0, w0, y0] = profile[next - 1], [z1, w1, y1] = profile[next];
    const t = (z / d - z0) / (z1 - z0);
    const width = w / 2 * THREE.MathUtils.lerp(w0, w1, t);
    const y = THREE.MathUtils.lerp(y0, y1, t);
    const wheel = Math.min(...arches.map(center => Math.abs(center - z)));
    const bottom = -.19 + .32 * Math.sqrt(Math.max(0, 1 - (wheel / radius) ** 2));
    const lower = Math.min(y - .038, bottom);
    const shoulder = Math.max(lower + .014, y - .063);
    return [[-width * .62, y, z], [width * .62, y, z], [width * .89, y - .019, z],
      [width, shoulder, z], [width * .992, lower, z], [width * .79, lower - .028, z],
      [-width * .79, lower - .028, z], [-width * .992, lower, z], [-width, shoulder, z], [-width * .89, y - .019, z]];
  }));
}

const paints = new Map<number, THREE.MeshPhysicalMaterial>();
const shells = new Map<string, THREE.Mesh[]>();

export function carShell(style: Style, w: number, d: number, roofY: number, color: number, patrol: boolean) {
  const key = `${style}/${color}/${patrol}`;
  let meshes = shells.get(key);
  if (meshes) return meshes.map(mesh => mesh.clone());
  let paint = paints.get(color);
  if (!paint) {
    paint = enamel(color);
    paints.set(color, paint);
  }
  const f = design[style], half = w / 2;
  const parts = new VehicleParts();
  parts.add(paint, shell(style, w, d));
  greenhouse(parts, patrol ? navy : paint, style, half, d, roofY);
  const front = d * .497, back = -.497 * d;
  parts.rounded(dark, [0, .027, front], [w * .43, .146, .09]);
  parts.box(bright, [0, .097, front + .05], [w * .40, .014, .021]);
  for (const y of [-.013, .023, .055]) parts.box(bearing, [0, y, front + .049], [w * .36, .01, .016]);
  parts.rounded(paint, [0, -.094, front - .015], [w * .87, .12, .16]);
  parts.rounded(dark, [0, -.146, front - .003], [w * .66, .052, .148]);
  parts.rounded(paint, [0, -.089, back + .009], [w * .89, .145, .185]);
  parts.rounded(dark, [0, -.151, back - .016], [w * .74, .072, .13]);
  parts.rounded(dark, [0, .055, back - .027], [.34, .125, .036]);
  parts.box(white, [0, .056, back - .048], [.284, .093, .012]);
  parts.box(bearing, [0, .056, back - .055], [.145, .011, .003]);
  parts.rounded(bright, [0, .104, front + .028], [.062, .041, .03]);
  for (const side of [-1, 1]) {
    parts.rounded(dark, [side * half * .65, .118, front - .043], [w * .28, .127, .134], [0, side * .33, 0]);
    parts.rounded(head, [side * half * .635, .137, front + .026], [w * .195, .052, .058], [0, side * .34, 0]);
    parts.box(amber, [side * half * .864, .128, front - .067], [.076, .035, .07], [0, side * .54, 0]);
    parts.rounded(dark, [side * half * .664, .118, back + .039], [w * .268, .128, .134], [0, -side * .3, 0]);
    parts.rounded(tail, [side * half * .662, .126, back + .006], [w * .226, .048, .073], [0, -side * .31, 0]);
    parts.box(tail, [side * half * .72, .074, back + .008], [w * .126, .02, .052], [0, -side * .3, 0]);
    parts.rounded(bearing, [side * half * .58, -.183, back + .012], [.111, .073, .13]);
    const mirrorZ = d * (f.baseFront - .082);
    parts.strut(dark, [side * half * .78, .31, mirrorZ], [side * (half + .052), .365, mirrorZ], .052);
    parts.rounded(patrol ? navy : paint, [side * (half + .062), .371, mirrorZ], [.196, .106, .184]);
    parts.rounded(glazing, [side * (half + .066), .372, mirrorZ - .077], [.16, .075, .041]);
    parts.rounded(dark, [side * half * .949, -.156, -.003], [.088, .095, d * .35]);
    for (const z of f.doors === 2 ? [.035, -.164] : [-.103]) {
      parts.box(dark, [side * half * .971, .127, d * z], [.02, .039, .18]);
      parts.box(bright, [side * half * .986, .134, d * z], [.015, .017, .127]);
    }
    if (patrol) {
      parts.box(navy, [side * half * .98, .008, -.005], [.034, .095, d * .39]);
      parts.box(bright, [side * half * 1.002, .016, .03], [.013, .075, .14], [side * .785, 0, 0]);
      parts.rounded(navy, [side * half * .72, .248, d * .372], [.15, .065, .34]);
    }
  }
  meshes = parts.meshes();
  shells.set(key, meshes);
  return meshes.map(mesh => mesh.clone());
}
