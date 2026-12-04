import * as THREE from 'three';
import { enamel, glazing, loft, ovalLoft, quad, VehicleParts, type Vertex } from './vehicle-geometry.ts';
import { woodTextures } from './textures.ts';

const hullPaint = enamel(0xd7532e);
const pearl = enamel(0xf0e6cc);
const navy = enamel(0x244a55);
const vinyl = new THREE.MeshStandardMaterial({ color: 0xf1d4ad, roughness: .52 });
const steel = new THREE.MeshStandardMaterial({ color: 0xc6d6db, roughness: .24, metalness: .75 });
const graphite = new THREE.MeshStandardMaterial({ color: 0x222d32, roughness: .48, metalness: .42 });
const ruby = new THREE.MeshStandardMaterial({ color: 0xc94736, emissive: 0xff4230, emissiveIntensity: .7 });
const jade = new THREE.MeshStandardMaterial({ color: 0x55b68e, emissive: 0x32e390, emissiveIntensity: .6 });
const steering = new THREE.TorusGeometry(.127, .013, 6, 18);
const instrument = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
const stations = [
  [-2.85, 1.03, .405, -.39], [-2.74, 1.139, .417, -.49], [-2.28, 1.245, .421, -.563],
  [-1.18, 1.323, .427, -.575], [.13, 1.351, .452, -.584], [1.04, 1.287, .508, -.50],
  [1.81, 1.065, .603, -.346], [2.42, .727, .708, -.133], [2.94, .353, .802, .135],
  [3.23, .103, .858, .393], [3.29, .022, .864, .631],
] as const;

const center = (side: number, i: number, height: number, offset = 0): Vertex => {
  const [z, x, y] = stations[i];
  return [side * (x + offset), y + height, z];
};

function hull() {
  return loft(stations.map(([z, x, y, keel]): Vertex[] => [
    [-x * .944, y, z], [x * .944, y, z], [x, y - .055, z], [x * .967, y - .157, z],
    [x * .81, THREE.MathUtils.lerp(y, keel, .52), z], [x * .49, THREE.MathUtils.lerp(y, keel, .76), z],
    [0, keel, z], [-x * .49, THREE.MathUtils.lerp(y, keel, .76), z],
    [-x * .81, THREE.MathUtils.lerp(y, keel, .52), z], [-x * .967, y - .157, z], [-x, y - .055, z],
  ]));
}

function deck(start: number, end: number, scale: number, lift: number) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let i = start; i <= end; i++) {
    const [z, w, y] = stations[i];
    const x = w * scale;
    positions.push(-x, y + lift, z, x, y + lift, z);
    uvs.push(-x * .29 + .5, z * .58, x * .29 + .5, z * .58);
    const a = (i - start) * 2;
    if (a) indices.push(a - 2, a, a - 1, a - 1, a, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function boatModel() {
  const group = new THREE.Group(), parts = new VehicleParts();
  const shell = hull();
  parts.add(hullPaint, shell);
  shell.dispose();
  const foredeck = deck(5, 10, .924, .017);
  parts.add(pearl, foredeck);
  foredeck.dispose();
  const wood = woodTextures();
  const cockpit = new THREE.Mesh(deck(0, 5, .924, .013), new THREE.MeshStandardMaterial({
    color: 0xe6cfb0, map: wood?.map ?? null, bumpMap: wood?.bumpMap ?? null, bumpScale: .025, roughness: .65,
  }));
  cockpit.receiveShadow = true;
  group.add(cockpit);
  parts.rounded(navy, [0, .65, .49], [1.78, .51, .823], [.085, 0, 0]);
  parts.rounded(pearl, [0, .899, .48], [1.83, .135, .765], [.04, 0, 0]);
  parts.rounded(graphite, [0, .941, .38], [.73, .061, .42], [-.04, 0, 0]);
  for (const x of [-.202, 0, .202]) {
    parts.add(steel, instrument, [x, .975, .352], [.063, 1, .063]);
    parts.add(glazing, instrument, [x, .977, .352], [.051, 1, .051]);
  }
  parts.add(graphite, steering, [.34, .962, .076], [1, 1, 1], [.42, 0, 0]);
  parts.strut(steel, [.34, .928, .117], [.34, .969, .058], .041);
  parts.strut(steel, [.227, .961, .076], [.453, .961, .076], .018);
  const shield = glazing.clone();
  shield.color.setHex(0x365a69);
  shield.transparent = true;
  shield.opacity = .69;
  shield.depthWrite = false;
  shield.side = THREE.DoubleSide;
  const windscreen: Vertex[] = [[-.858, .915, .635], [.858, .915, .635], [.733, 1.258, .484], [-.733, 1.258, .484]];
  const wind = new THREE.Mesh(quad(windscreen[0], windscreen[1], windscreen[2], windscreen[3]), shield);
  group.add(wind);
  parts.strut(steel, windscreen[2], windscreen[3], .031);
  parts.strut(steel, windscreen[0], windscreen[1], .029);
  for (const side of [-1, 1]) {
    for (let i = 1; i < stations.length; i++) {
      parts.strut(graphite, center(side, i - 1, -.053, .005), center(side, i, -.053, .005), .055);
      parts.strut(pearl, center(side, i - 1, -.125, -.012), center(side, i, -.125, -.012), .036);
    }
    const outerLower = windscreen[side < 0 ? 0 : 1], outerUpper = windscreen[side < 0 ? 3 : 2];
    const aft: Vertex = [side * .91, .949, .119];
    const sideGlass = quad(outerLower, outerUpper, aft, [side * .89, .931, .204]);
    group.add(new THREE.Mesh(sideGlass, shield));
    parts.strut(steel, outerUpper, aft, .028);
    parts.strut(steel, outerUpper, outerLower, .03);
    parts.strut(steel, [side * .47, .934, .635], [side * .407, 1.256, .484], .02);
    const seatX = side * .53;
    parts.rounded(navy, [seatX, .606, -.69], [.645, .335, .734]);
    parts.rounded(vinyl, [seatX, .772, -.659], [.608, .13, .558]);
    parts.rounded(navy, [seatX, .912, -1.018], [.654, .585, .205], [-.17, 0, 0]);
    parts.rounded(vinyl, [seatX, .919, -.923], [.556, .49, .125], [-.17, 0, 0]);
    parts.rounded(graphite, [side * .56, .311, -2.969], [.386, .694, .53], [-.06, 0, 0]);
    parts.rounded(navy, [side * .56, .616, -2.997], [.454, .331, .621], [-.08, 0, 0]);
    parts.rounded(pearl, [side * .56, .722, -3.009], [.383, .068, .52], [-.08, 0, 0]);
    for (const z of [-2.487, 1.33]) {
      const x = side * (z > 0 ? 1.049 : 1.032), y = z > 0 ? .541 : .437;
      parts.strut(steel, [x, y, z], [x, y + .08, z], .048);
      parts.strut(steel, [x, y + .076, z - .095], [x, y + .076, z + .095], .043);
    }
    parts.rounded(side < 0 ? ruby : jade, [side * 1.011, .592, 1.72], [.11, .075, .168]);
    const points: Vertex[] = [[side * .953, .609, 1.86], [side * .8, .916, 2.16],
      [side * .429, 1.036, 2.724], [side * .13, 1.007, 3.108], [0, .998, 3.181]];
    for (let i = 1; i < points.length; i++) parts.strut(steel, points[i - 1], points[i], .035);
    parts.strut(steel, points[2], [side * .477, .766, 2.754], .031);
  }
  parts.add(navy, ovalLoft([[1.49, .62, .403, .032], [1.94, .673, .493, .034], [2.47, .757, .27, .029], [2.64, .787, .12, .023]], 12));
  group.add(...parts.meshes());
  return group;
}
