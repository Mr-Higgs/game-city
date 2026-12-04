import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type Vertex = readonly [number, number, number];

export const boxGeometry = new THREE.BoxGeometry();
export const roundGeometry = new RoundedBoxGeometry(1, 1, 1, 1, .19);
const cylinder = new THREE.CylinderGeometry(.5, .5, 1, 10);

export const enamel = (color: number) => new THREE.MeshPhysicalMaterial({
  color, metalness: .32, roughness: .24, clearcoat: 1, clearcoatRoughness: .075, envMapIntensity: 1.35,
});
export const glazing = new THREE.MeshPhysicalMaterial({
  color: 0x243d49, metalness: .27, roughness: .13, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: 1.7,
});

export function quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

// Sections advance along +Z; vertices go clockwise viewed from the front.
export function loft(sections: readonly (readonly Vertex[])[], caps = true) {
  const count = sections[0].length;
  const positions = sections.flatMap(section => section.flat());
  const indices: number[] = [];
  for (let j = 1; j < sections.length; j++) {
    for (let i = 0; i < count; i++) {
      const a = (j - 1) * count + i, b = (j - 1) * count + (i + 1) % count;
      indices.push(a, a + count, b, b, a + count, b + count);
    }
  }
  if (caps) {
    for (const end of [0, sections.length - 1]) {
      const start = positions.length / 3;
      positions.push(...sections[end].flat());
      for (let i = 1; i < count - 1; i++) {
        if (end === 0) indices.push(start, start + i, start + i + 1);
        else indices.push(start, start + i + 1, start + i);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function ovalLoft(stations: readonly (readonly [z: number, y: number, rx: number, ry: number])[], sides = 16) {
  return loft(stations.map(([z, y, rx, ry]) => Array.from({ length: sides }, (_, i): Vertex => {
    const angle = i / sides * Math.PI * 2;
    return [Math.sin(angle) * rx, y + Math.cos(angle) * ry, z];
  })));
}

export class VehicleParts {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly transform = new THREE.Object3D();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, at: Vertex = [0, 0, 0],
    scale: Vertex = [1, 1, 1], rotation: Vertex = [0, 0, 0]) {
    const copy = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const attribute of Object.keys(copy.attributes)) {
      if (attribute !== 'position' && attribute !== 'normal') copy.deleteAttribute(attribute);
    }
    this.transform.position.set(...at);
    this.transform.scale.set(...scale);
    this.transform.rotation.set(...rotation);
    this.transform.updateMatrix();
    copy.applyMatrix4(this.transform.matrix);
    let entries = this.parts.get(material);
    if (!entries) this.parts.set(material, entries = []);
    entries.push(copy);
  }

  box(material: THREE.Material, at: Vertex, scale: Vertex, rotation?: Vertex) {
    this.add(material, boxGeometry, at, scale, rotation);
  }

  rounded(material: THREE.Material, at: Vertex, scale: Vertex, rotation?: Vertex) {
    this.add(material, roundGeometry, at, scale, rotation);
  }

  strut(material: THREE.Material, from: Vertex, to: Vertex, diameter: number) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const center = a.clone().lerp(b, .5);
    const axis = b.sub(a);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
    const rotation = new THREE.Euler().setFromQuaternion(q);
    this.add(material, cylinder, [center.x, center.y, center.z], [diameter, axis.length(), diameter],
      [rotation.x, rotation.y, rotation.z]);
  }

  meshes(castShadow = true) {
    return [...this.parts].map(([material, entries]) => {
      const geometry = entries.length === 1 ? entries[0] : mergeGeometries(entries)!;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      return mesh;
    });
  }
}
