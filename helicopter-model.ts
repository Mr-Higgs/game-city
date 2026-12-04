import * as THREE from 'three';
import { enamel, glazing, loft, ovalLoft, quad, VehicleParts, type Vertex } from './vehicle-geometry.ts';

const metal = new THREE.MeshStandardMaterial({ color: 0x424f55, roughness: .39, metalness: .73 });
const trim = new THREE.MeshStandardMaterial({ color: 0xe8ddbd, roughness: .37, metalness: .29 });
const dark = new THREE.MeshStandardMaterial({ color: 0x232b30, roughness: .55, metalness: .3 });
const port = new THREE.MeshStandardMaterial({ color: 0xff5a4c, emissive: 0xff3b2d, emissiveIntensity: 1.4, roughness: .2 });
const starboard = new THREE.MeshStandardMaterial({ color: 0x8dffcf, emissive: 0x35e8a0, emissiveIntensity: 1.4, roughness: .2 });
const landing = new THREE.MeshStandardMaterial({ color: 0xf0e1cf, emissive: 0xffebc8, emissiveIntensity: .48, roughness: .21 });
const disc = new THREE.CircleGeometry(4.15, 36);
const exhaust = new THREE.CylinderGeometry(.5, .44, 1, 12).rotateX(Math.PI / 2);
const frameMeshes = new Map<number, THREE.Mesh[]>();

const cabin = [
  [-1.99, .31, .27, .28], [-1.73, .31, .63, .51], [-1.25, .30, .88, .67],
  [-.65, .29, 1.015, .698], [.43, .265, 1.04, .718], [1.30, .217, .924, .68],
  [1.85, .124, .655, .484], [2.12, .077, .387, .305], [2.19, .068, .166, .175],
] as const;
function canopyPoint(station: number, angle: number, inflate = 1.007): Vertex {
  const [z, y, width, height] = cabin[station];
  return [width * Math.sin(angle) * inflate, y + height * Math.cos(angle) * inflate, z];
}
function window(parts: VehicleParts, station: number, start: number, end: number, startCut: number, endCut: number) {
  const interpolate = (a: Vertex, b: Vertex, t: number): Vertex =>
    [THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[1], b[1], t), THREE.MathUtils.lerp(a[2], b[2], t)];
  for (let i = start; i < end; i++) {
    const a = canopyPoint(station, i * Math.PI / 10);
    const b = canopyPoint(station, (i + 1) * Math.PI / 10);
    const c = canopyPoint(station + 1, (i + 1) * Math.PI / 10);
    const d = canopyPoint(station + 1, i * Math.PI / 10);
    const strip = i === start ? .045 : 0, endStrip = i === end - 1 ? .955 : 1;
    const point = (s: number, t: number) => interpolate(interpolate(a, b, s), interpolate(d, c, s), t);
    parts.add(glazing, quad(point(endStrip, startCut), point(strip, startCut), point(strip, endCut), point(endStrip, endCut)));
  }
}

function frameFor(color: number) {
  let template = frameMeshes.get(color);
  if (template) return template;
  const paint = enamel(color), parts = new VehicleParts();
  parts.add(paint, ovalLoft(cabin, 20));
  parts.add(paint, ovalLoft([[-4.89, .49, .081, .104], [-4.57, .483, .145, .155], [-3.92, .443, .17, .188],
    [-2.84, .342, .247, .23], [-1.47, .262, .505, .398]], 12));
  parts.add(dark, ovalLoft([[-1.58, .858, .18, .124], [-1.23, .887, .46, .245], [-.53, .944, .55, .293],
    [.19, .944, .385, .229], [.61, .867, .155, .134]], 14));
  parts.add(paint, ovalLoft([[-5.02, .86, .041, .42], [-4.78, .82, .085, .53], [-4.37, .619, .11, .405],
    [-4.11, .54, .07, .175]], 12));
  parts.add(trim, ovalLoft([[-5.045, 1.21, .028, .087], [-4.8, 1.265, .044, .092], [-4.66, 1.223, .032, .065]], 10));
  for (const side of [-1, 1]) {
    window(parts, 3, side < 0 ? 16 : 2, side < 0 ? 18 : 4, .086, .922);
    window(parts, 4, side < 0 ? 16 : 2, side < 0 ? 18 : 4, .046, 1);
    window(parts, 5, side < 0 ? 16 : 0, side < 0 ? 20 : 4, 0, .97);
    parts.add(metal, exhaust, [side * .365, .997, -1.2], [.20, .2, .58], [.17, 0, 0]);
    parts.add(dark, exhaust, [side * .365, .955, -1.49], [.146, .147, .021]);
    for (let i = 0; i < 4; i++) parts.box(metal, [side * (.484 + i * .012), 1.065, -.95 + i * .107], [.026, .079, .037], [0, 0, side * .49]);
    parts.rounded(trim, [side * .962, .327, -.1], [.174, .071, 1.8], [0, side * -.034, .075]);
    parts.box(metal, [side * 1.02, .488, -.26], [.026, .044, .146]);
    parts.rounded(metal, [side * .99, .62, -.49], [.108, .133, .19]);
    parts.rounded(side < 0 ? port : starboard, [side * 1.038, .632, -.456], [.065, .078, .135]);
    const x = side * 1.04;
    parts.strut(metal, [x, -.61, -1.71], [x, -.61, 1.57], .128);
    parts.strut(metal, [x, -.61, 1.57], [x, -.54, 1.9], .128);
    parts.strut(metal, [x, -.54, 1.9], [x, -.415, 2.07], .115);
    parts.strut(metal, [x, -.61, -1.71], [x, -.555, -1.91], .12);
    for (const z of [-.92, 1]) {
      parts.strut(metal, [side * .53, -.26, z], [x, -.61, z + .12], .104);
      parts.strut(dark, [x, -.61, z + .065], [x, -.61, z + .21], .146);
    }
  }
  parts.add(trim, ovalLoft([[-4.12, .482, .073, .029], [-3.94, .496, .501, .043],
    [-3.60, .498, .785, .052], [-3.46, .502, .64, .046], [-3.39, .503, .092, .027]], 10));
  parts.rounded(landing, [0, -.295, 1.85], [.23, .112, .21], [.5, 0, 0]);
  parts.strut(metal, [0, 1.17, -.22], [0, 1.65, -.22], .149);
  parts.strut(dark, [0, 1.38, -.22], [0, 1.49, -.22], .224);
  template = parts.meshes();
  frameMeshes.set(color, template);
  return template;
}

function rotorBlade(length: number, root: number, chord: number) {
  return loft([[root, chord * .84], [root + .17, chord], [length * .86, chord * .8], [length, chord * .55]]
    .map(([z, w], i) => [[-w * .45 + i * .015, .018, z], [w * .51 + i * .015, .009, z],
      [w * .45 + i * .015, -.012, z], [-w * .38 + i * .015, -.013, z]] as Vertex[]));
}

const rotorParts = new VehicleParts();
rotorParts.strut(metal, [0, -.055, 0], [0, .093, 0], .32);
const mainBlade = rotorBlade(4.15, .21, .235);
for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
  rotorParts.add(dark, mainBlade, [0, 0, 0], [1, 1, 1], [0, yaw, 0]);
  rotorParts.box(trim, [Math.sign(yaw) * 3.91, .019, 0], [.195, .006, .134]);
  rotorParts.strut(metal, [0, -.036, 0], [Math.sign(yaw) * .38, -.022, 0], .075);
}
const rotorTemplate = rotorParts.meshes();
const tailParts = new VehicleParts();
tailParts.strut(metal, [-.13, 0, 0], [.143, 0, 0], .195);
for (let i = 0; i < 3; i++) {
  const angle = i * Math.PI * 2 / 3;
  tailParts.add(dark, rotorBlade(.8, .072, .112), [.13, 0, 0], [1, 1, 1], [angle, 0, Math.PI / 2]);
  tailParts.box(trim, [.149, -.693 * Math.sin(angle), .693 * Math.cos(angle)], [.009, .062, .115], [angle, 0, 0]);
}
const tailTemplate = tailParts.meshes();

export function helicopterModel(color: number) {
  const group = new THREE.Group(), frame = new THREE.Group();
  group.add(frame);
  frame.add(...frameFor(color).map(mesh => mesh.clone()));
  const rotor = new THREE.Group(), tailRotor = new THREE.Group();
  rotor.position.set(0, 1.62, -.22);
  tailRotor.position.set(.22, .73, -4.55);
  frame.add(rotor, tailRotor);
  rotor.add(...rotorTemplate.map(mesh => mesh.clone()));
  tailRotor.add(...tailTemplate.map(mesh => mesh.clone()));
  const blur = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({
    color: 0x182932, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false,
  }));
  blur.position.y = -.015;
  blur.rotation.x = -Math.PI / 2;
  rotor.add(blur);
  return { group, frame, rotor, tailRotor, blur };
}
