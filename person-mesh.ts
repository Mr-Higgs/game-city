import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type PersonRole = 'player' | 'pedestrian' | 'officer';

export const joints = [
  [0, .91, 0, -1], [0, .97, 0, 0], [0, 1.47, 0, 1],
  [-.225, 1.387, 0, 1], [-.225, 1.124, 0, 3],
  [.225, 1.387, 0, 1], [.225, 1.124, 0, 5],
  [-.108, .91, 0, 0], [-.108, .492, 0, 7], [-.108, .083, 0, 8],
  [.108, .91, 0, 0], [.108, .492, 0, 10], [.108, .083, 0, 11],
] as const;

const civilians = [
  { shirt: 0x527f78, pants: 0x263649, skin: 0x9a6042, hair: 0x271b18, shoe: 0xe1d8c8, long: false },
  { shirt: 0xc99a54, pants: 0x4f574e, skin: 0xc79a72, hair: 0x5c3f2b, shoe: 0x68432e, long: false },
  { shirt: 0x885b76, pants: 0x343642, skin: 0x6e4233, hair: 0x241818, shoe: 0x2c2934, long: true },
  { shirt: 0x466a8c, pants: 0x5d5547, skin: 0xa9704e, hair: 0x33251d, shoe: 0xddd3b8, long: true },
  { shirt: 0xc18177, pants: 0x3d414a, skin: 0xd9ab8b, hair: 0x754331, shoe: 0x63534a, long: false },
  { shirt: 0x718768, pants: 0x3b485d, skin: 0x885033, hair: 0x181918, shoe: 0x354438, long: false },
];
export const pedestrianStyles = civilians.length;
const player = { shirt: 0xae5b34, pants: 0x324859, skin: 0xb97d56, hair: 0x342720, shoe: 0x4e524d, long: true };
const uniform = { shirt: 0x273950, pants: 0x202f44, shoe: 0x24272b, long: false };
const geometryCache = new Map<string, THREE.BufferGeometry>();
const surface = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .81, metalness: 0 });

type Ring = readonly [height: number, width: number, depth: number, offsetZ?: number, offsetX?: number];

function contour(x: number, y: number, z: number, rings: readonly Ring[], slices: number) {
  const position = [], indices = [];
  for (const [h, w, d, offsetZ = 0, offsetX = 0] of rings) {
    for (let i = 0; i < slices; i++) {
      const angle = i / slices * 2 * Math.PI;
      position.push(x + offsetX + Math.cos(angle) * w, y + h, z + offsetZ + Math.sin(angle) * d);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < slices; i++) {
    const a = r * slices + i, b = r * slices + (i + 1) % slices;
    indices.push(a, a + slices, b, b, a + slices, b + slices);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function buildPerson(role: PersonRole, style: number, detail: boolean) {
  const officer = role === 'officer';
  const lead = role === 'player';
  const palette = lead ? player : officer ? { ...civilians[style], ...uniform } : civilians[style];
  const { shirt, pants, skin, hair, shoe } = palette;
  const ink = 0x26292c, sole = officer ? 0x181a1d : 0xd0c4ae;
  const segments = detail ? 16 : 8;
  const shapes: THREE.BufferGeometry[] = [];
  const color = new THREE.Color(), positions = new THREE.Vector3();
  const shade = (base: number, scale: number) => new THREE.Color(base).multiplyScalar(scale).getHex();

  function piece(mesh: THREE.BufferGeometry, tone: number, joint: number, next?: number, blend = 0) {
    const vertices = mesh.getAttribute('position');
    const rgb = new Float32Array(vertices.count * 3);
    const bones = new Uint16Array(vertices.count * 4);
    const weights = new Float32Array(vertices.count * 4);
    color.setHex(tone);
    for (let i = 0; i < vertices.count; i++) {
      positions.fromBufferAttribute(vertices, i);
      const light = 1 + .046 * Math.sin(positions.y * 47 + positions.z * 24) * Math.cos(positions.x * 41);
      rgb.set([color.r * light, color.g * light, color.b * light], i * 3);
      const mix = next === undefined ? 0
        : THREE.MathUtils.smoothstep(joints[next][1] - positions.y, -blend, blend);
      bones[i * 4] = joint;
      bones[i * 4 + 1] = next ?? joint;
      weights[i * 4] = 1 - mix;
      weights[i * 4 + 1] = mix;
    }
    mesh.deleteAttribute('uv');
    mesh.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    mesh.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
    mesh.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    shapes.push(mesh);
  }
  function volume(tone: number, joint: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0) {
    piece(new THREE.SphereGeometry(1, detail ? 12 : 6, detail ? 8 : 4)
      .scale(w, h, d).rotateZ(roll).translate(x, y, z), tone, joint);
  }
  function panel(tone: number, joint: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0) {
    piece(new THREE.BoxGeometry(w, h, d).rotateZ(roll).translate(x, y, z), tone, joint);
  }
  function shell(tone: number, joint: number, x: number, y: number, z: number, rings: readonly Ring[], next?: number, blend?: number) {
    piece(contour(x, y, z, rings, segments), tone, joint, next, blend);
  }

  shell(pants, 0, 0, .9, .012, [[-.107, 0, 0], [-.088, .154, .091], [-.038, .191, .125], [.03, .184, .122], [.09, .155, .104], [.105, 0, 0]]);
  shell(shirt, 1, 0, .95, 0, [[0, 0, 0], [.004, .161, .106], [.045, .173, .112], [.115, .156, .108],
    [.213, .168, .119, -.001], [.315, .206, .133, -.007], [.405, .226, .116, .004], [.453, .173, .092, .009],
    [.485, .092, .074], [.492, 0, 0]]);
  volume(skin, 2, 0, 1.46, .005, .066, .114, .062);
  const jaw = !officer && !lead && style % 2 === 0 ? .077 : .083;
  shell(skin, 2, 0, 1.6, 0, [[-.122, 0, 0, -.022], [-.115, .048, .048, -.027], [-.083, jaw, .075, -.014],
    [-.038, .091, .093, -.009], [.01, .099, .096], [.064, .094, .091, .007],
    [.104, .068, .074, .01], [.129, 0, 0, .012]]);
  if (officer) {
    shell(ink, 2, 0, 1.68, .008, [[0, 0, 0], [.003, .106, .104], [.023, .113, .107], [.03, 0, 0]]);
    shell(shade(shirt, 1.24), 2, 0, 1.697, .006, [[0, .106, .103], [.013, .119, .117], [.048, .112, .106], [.064, .078, .082], [.072, 0, 0]]);
    volume(ink, 2, 0, 1.696, -.101, .104, .009, .074);
  } else {
    const high = !lead && style === 2 ? .026 : 0;
    shell(hair, 2, 0, 1.69, .013, [[-.055, 0, 0, .037], [-.049, .074, .041, .059], [-.015, .098, .089, .027],
      [.012, .1, .105, .003], [.046 + high, .088, .094], [.065 + high, .053, .063, -.003], [.071 + high, 0, 0, -.009]]);
    if (detail && !lead && style === 4) volume(hair, 2, 0, 1.66, .103, .061, .087, .048);
    if (detail && (lead || style === 1)) volume(shade(hair, 1.24), 2, -.025, 1.729, -.053, .065, .035, .051, .22);
  }
  if (detail) {
    const gold = 0xaf8b4d;
    const trim = shade(shirt, .64);
    const collar = lead ? 0xd9bc96 : shade(shirt, .88);
    volume(skin, 2, 0, 1.594, -.1, .023, .036, .028, -.04);
    volume(shade(skin, .51), 2, 0, 1.55, -.096, .032, .004, .007);
    volume(shade(skin, 1.06), 2, 0, 1.543, -.093, .028, .006, .008);
    for (const side of [-1, 1]) {
      volume(skin, 2, side * .097, 1.586, .005, .017, .028, .017, side * .21);
      volume(shade(skin, .59), 2, side * .106, 1.586, -.006, .009, .016, .008);
      volume(0xd2beac, 2, side * .041, 1.623, -.09, .019, .007, .007);
      volume(0x4a3629, 2, side * .039, 1.623, -.096, .007, .007, .004);
      volume(0x2a211e, 2, side * .039, 1.623, -.099, .003, .0045, .002);
      volume(hair, 2, side * .044, 1.643, -.09, .026, .006, .009, side * .12);
      if (lead || officer || palette.long) {
        panel(collar, 1, side * .055, 1.384, -.097, .041, .115, .015, side * -.45);
        panel(trim, 1, side * .105, 1.284, -.129, .115, .071, .008, side * -.04);
        panel(shade(shirt, 1.22), 1, side * .105, 1.32, -.134, .118, .018, .009);
      }
    }
    if (lead) {
      panel(0xdccbb4, 1, 0, 1.317, -.132, .057, .113, .012);
      for (let i = 0; i < 6; i++) volume(0xead7bd, 1, -.024, 1.045 + i * .045, -.125, .007, .007, .005);
      panel(shade(shirt, .75), 1, 0, 1.337, .121, .338, .012, .007);
    }
    if (officer) {
      volume(gold, 2, 0, 1.737, -.104, .019, .021, .006);
      panel(ink, 1, 0, 1.212, -.129, .022, .336, .006);
      for (let i = 0; i < 6; i++) volume(0x8d98a1, 1, 0, 1.067 + i * .044, -.137, .005, .005, .004);
      panel(gold, 1, .112, 1.346, -.127, .032, .033, .009, Math.PI / 4);
      panel(0xabb5bb, 1, -.112, 1.345, -.127, .056, .012, .006);
      panel(ink, 1, .135, 1.369, -.111, .037, .08, .022, -.16);
      panel(ink, 1, .138, 1.421, -.104, .006, .045, .009, -.13);
      shell(ink, 0, 0, .956, 0, [[-.034, .179, .123], [.017, .176, .119]]);
      panel(0x8f9ba2, 0, 0, .949, -.125, .053, .038, .01);
      panel(ink, 0, .17, .918, .018, .069, .104, .073, -.1);
      panel(ink, 0, -.136, .929, .093, .072, .08, .048, -.09);
    }
  }

  for (const [upper, lower, thigh, shin, foot] of [[3, 4, 7, 8, 9], [5, 6, 10, 11, 12]]) {
    const [x, shoulder] = joints[upper], side = Math.sign(x);
    const sleeveDepth = palette.long ? -.484 : -.139;
    shell(shirt, upper, x, shoulder, 0, [[sleeveDepth, palette.long ? .04 : .058, palette.long ? .046 : .06],
      ...(palette.long ? [[-.357, .053, .055], [-.258, .054, .056]] as const : []),
      [-.12, .066, .066], [-.053, .075, .076], [.008, .068, .071, 0, -side * .014],
      [.05, .052, .056, 0, -side * .035], [.069, 0, 0, 0, -side * .062]], lower, .058);
    shell(palette.long ? shade(shirt, .72) : shade(skin, .97), upper, x, shoulder, 0, palette.long
      ? [[-.493, .039, .043], [-.469, .042, .047]]
      : [[-.49, .035, .034], [-.413, .044, .047], [-.324, .052, .057], [-.265, .052, .052],
        [-.19, .054, .053], [-.132, .057, .057]], lower, .063);
    if (detail && !palette.long) {
      shell(shade(shirt, .77), upper, x, shoulder, 0, [[-.147, .058, .061], [-.13, .061, .063]]);
      if (officer) panel(0x526d87, upper, x + side * .073, shoulder - .064, -.003, .008, .065, .057);
    }
    volume(skin, lower, x, .875, -.004, .037, .063, .028, side * -.13);
    if (detail) volume(shade(skin, 1.04), lower, x - side * .026, .88, -.029, .018, .032, .013, side * -.32);
    const lx = joints[thigh][0];
    shell(pants, thigh, lx, .91, 0, [[-.852, .061, .071], [-.799, .063, .072], [-.756, .059, .066],
      [-.698, .067, .072], [-.575, .077, .087, .023], [-.453, .074, .084, .002],
      [-.406, .075, .092, -.013], [-.333, .084, .092], [-.198, .095, .104], [-.059, .105, .111],
      [.015, .105, .102], [.081, 0, 0]], shin, .096);
    shell(shoe, foot, lx, 0, -.052, [[.013, .066, .121, -.003], [.045, .071, .132, -.003],
      [.063, .065, .126, .002], [.092, .057, .099, .026], [.122, .048, .071, .043], [.133, 0, 0, .054]]);
    shell(sole, foot, lx, 0, -.052, [[.003, 0, 0], [.004, .065, .122, -.003], [.013, .072, .131, -.003],
      [.031, .072, .132, -.003], [.037, .07, .129, -.003]]);
    if (detail && !officer) for (let lace = 0; lace < 3; lace++) {
      panel(sole, foot, lx, .077 + lace * .011, -.109 + lace * .021, .053, .005, .006, side * .08);
    }
  }
  return mergeGeometries(shapes);
}

export function personMesh(role: PersonRole, style: number, detail: boolean) {
  const key = `${role}:${style}:${detail}`;
  let geometry = geometryCache.get(key);
  if (!geometry) {
    geometry = buildPerson(role, style, detail);
    geometryCache.set(key, geometry);
  }
  const mesh = new THREE.SkinnedMesh(geometry, surface);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .84, 0), 1.27);
  mesh.castShadow = detail;
  mesh.receiveShadow = true;
  return mesh;
}
