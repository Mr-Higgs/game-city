import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { attribute, Fn, mat4, normalLocal, positionLocal, transformNormal } from 'three/tsl';
import type { CityBatching } from './city.ts';

const columns = ['batchMatrix0', 'batchMatrix1', 'batchMatrix2', 'batchMatrix3'];
export const batchMatrixColumn = (i: number) => attribute<'vec4'>(columns[i], 'vec4');
const batchMatrix = mat4(batchMatrixColumn(0), batchMatrixColumn(1), batchMatrixColumn(2), batchMatrixColumn(3));
export const batchPosition = Fn(() => {
  normalLocal.assign(transformNormal(normalLocal, batchMatrix));
  return batchMatrix.mul(positionLocal).xyz;
})();

// Named geometry attributes let Three share node builder state without sharing instance buffers.
export class SharedBatchGeometry extends THREE.InstancedBufferGeometry {
  readonly matrices: THREE.InstancedInterleavedBuffer;

  constructor(shape: THREE.BufferGeometry, capacity: number) {
    super();
    THREE.BufferGeometry.prototype.copy.call(this, shape);
    this.instanceCount = 0;
    this.matrices = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 16), 16);
    for (const [i, name] of columns.entries()) {
      this.setAttribute(name, new THREE.InterleavedBufferAttribute(this.matrices, 4, i * 4));
    }
  }
}

export function nodeBatchMaterial(renderer: WebGPURenderer, source: THREE.Material, tint = false) {
  const material = renderer.library.fromMaterial(source)!;
  if (tint) material.vertexColors = true;
  material.positionNode = batchPosition;
  return material;
}

export function nodeCityBatching(renderer: WebGPURenderer): CityBatching {
  return {
    material: source => nodeBatchMaterial(renderer, source, true),
    mesh(shape, material, stamps) {
      const geometry = new SharedBatchGeometry(shape, stamps.length);
      geometry.instanceCount = stamps.length;
      const colors = new THREE.InstancedBufferAttribute(new Float32Array(stamps.length * 3), 3);
      geometry.setAttribute('color', colors);
      if (!shape.boundingSphere) shape.computeBoundingSphere();
      geometry.boundingSphere = new THREE.Sphere();
      const bounds = new THREE.Sphere();
      const color = new THREE.Color();
      for (const [i, { matrix, tint }] of stamps.entries()) {
        matrix.toArray(geometry.matrices.array, i * 16);
        color.setHex(tint).toArray(colors.array, i * 3);
        geometry.boundingSphere.union(bounds.copy(shape.boundingSphere!).applyMatrix4(matrix));
      }
      return new THREE.Mesh(geometry, material);
    },
    dispose(mesh) {
      if (mesh.geometry instanceof SharedBatchGeometry) mesh.geometry.dispose();
    },
  };
}
