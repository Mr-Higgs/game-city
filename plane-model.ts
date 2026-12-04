import * as THREE from 'three';
import { enamel, glazing, loft, ovalLoft, VehicleParts, type Vertex } from './vehicle-geometry.ts';

const paint = enamel(0xe9e8da);
const burgundy = enamel(0x983e37);
const dark = new THREE.MeshStandardMaterial({ color: 0x282f33, roughness: .49, metalness: .25 });
const alloy = new THREE.MeshStandardMaterial({ color: 0xb4c2c4, roughness: .28, metalness: .7 });
const port = new THREE.MeshStandardMaterial({ color: 0xff554d, emissive: 0xc32525, emissiveIntensity: .6 });
const starboard = new THREE.MeshStandardMaterial({ color: 0x59ce82, emissive: 0x26ae76, emissiveIntensity: .6 });
const wheel = new THREE.LatheGeometry([
  [.023, -.093], [.18, -.093], [.221, -.065], [.233, -.034], [.233, .034], [.221, .065], [.18, .093], [.023, .093],
].map(([r, x]) => new THREE.Vector2(r, x)), 18).rotateZ(Math.PI / 2);
const hub = new THREE.CylinderGeometry(.121, .121, .2, 14).rotateZ(Math.PI / 2);

function airfoil(side: number, span: number, chord: number, sweep: number, center: number) {
  return loft([[.06, 1, .071], [.24, .97, .074], [span * .76, .64, .046], [span - .13, .48, .031], [span, .34, .023]]
    .map(([x, scale, h]): Vertex[] => {
      const c = chord * scale, z = -side * (center - sweep * x), lift = x * .035;
      const section = [[-.49, 0], [-.4, .57], [-.19, 1], [.13, .81], [.48, .18], [.5, -.14],
        [.07, -.42], [-.32, -.42], [-.467, -.27]];
      return section.map(([a, b]) => [z + c * a, lift + h * b, x]);
    }));
}

function makePlane() {
  const parts = new VehicleParts();
  parts.add(paint, ovalLoft([
    [-2.93, .013, .064, .086], [-2.68, .006, .135, .143], [-1.99, -.027, .246, .24],
    [-1.01, -.038, .4, .36], [-.33, -.039, .518, .46], [.66, -.014, .555, .483],
    [1.57, -.016, .452, .399], [2.02, -.035, .352, .33], [2.30, -.032, .268, .272],
  ], 20));
  parts.add(burgundy, ovalLoft([[1.57, -.017, .455, .401], [1.91, -.029, .398, .369], [2.15, -.034, .324, .31],
    [2.38, -.032, .253, .256], [2.438, -.03, .214, .222]], 20));
  const front = ovalLoft([[2.426, -.03, .117, .117], [2.563, -.03, .095, .095], [2.715, -.03, .025, .025]], 16);
  parts.add(alloy, front);
  parts.add(glazing, ovalLoft([[-.914, .275, .304, .166], [-.593, .388, .397, .222],
    [-.219, .449, .455, .244], [.63, .45, .456, .246], [1.282, .364, .366, .181], [1.55, .268, .267, .111]], 20));
  parts.add(paint, ovalLoft([[-.087, .446, .451, .241], [-.037, .452, .463, .249], [.013, .454, .464, .247],
    [.044, .455, .452, .236]], 16));
  parts.add(burgundy, ovalLoft([[-2.77, .469, .029, .41], [-2.46, .475, .066, .643], [-2.146, .443, .085, .542],
    [-1.806, .294, .091, .32], [-1.355, .157, .083, .137]], 14));
  for (const side of [-1, 1]) {
    const wing = airfoil(side, 4.19, 1.47, .079, .22);
    const elevator = airfoil(side, 1.29, .73, .123, -2.44);
    parts.add(paint, wing, [0, -.229, 0], [1, 1, 1], [0, side * Math.PI / 2, 0]);
    parts.add(paint, elevator, [0, .12, 0], [1, 1, 1], [0, side * Math.PI / 2, 0]);
    parts.rounded(burgundy, [side * 4.03, -.086, -.09], [.301, .062, .53], [0, side * .13, side * .035]);
    parts.rounded(side < 0 ? port : starboard, [side * 4.125, -.068, .071], [.113, .069, .133]);
    parts.box(burgundy, [side * 2.81, -.082, -.098], [.218, .015, .97], [0, side * -.085, side * .036]);
    parts.box(dark, [side * 2.92, -.079, -.479], [1.61, .023, .017], [0, side * -.12, side * .036]);
    const x = side * .81;
    parts.strut(alloy, [side * .297, -.306, .18], [x, -.713, .412], .08);
    parts.strut(alloy, [side * .141, -.317, .76], [x, -.713, .412], .055);
    parts.add(dark, wheel, [x, -.72, .412]);
    parts.add(alloy, hub, [x, -.72, .412]);
    for (let i = 0; i < 4; i++)
      parts.box(dark, [side * (.386 + i * .012), .027, 1.631 - i * .103], [.052, .106, .038], [0, 0, side * -.28]);
    parts.strut(alloy, [side * .321, -.274, 1.696], [side * .313, -.293, 1.423], .066);
    const angle = side > 0 ? -.45 : Math.PI - .45;
    const prop = loft([[.096, .064], [.26, .091], [.61, .085], [.854, .042]]
      .map(([span, w]): Vertex[] => [[-w * .32, .024, span], [w * .62, .008, span],
        [w * .51, -.017, span], [-w * .4, -.017, span]])).rotateX(Math.PI / 2);
    parts.add(dark, prop, [0, -.031, 2.47], [1, 1, 1], [0, 0, angle]);
    parts.rounded(paint, [.771 * Math.sin(angle), -.031 - .771 * Math.cos(angle), 2.486],
      [.073, .146, .031], [0, 0, angle]);
  }
  parts.strut(alloy, [0, -.316, 1.744], [0, -.779, 1.68], .067);
  parts.add(dark, wheel, [0, -.784, 1.68], [.77, .73, .73]);
  parts.add(alloy, hub, [0, -.784, 1.68], [.75, .73, .73]);
  parts.strut(dark, [0, .453, -1], [0, .745, -1.257], .022);
  return parts.meshes();
}

let template: THREE.Mesh[] | undefined;

export function parkedPlane() {
  template ??= makePlane();
  const group = new THREE.Group();
  group.position.set(311, .968, -490);
  group.add(...template.map(mesh => mesh.clone()));
  return group;
}
