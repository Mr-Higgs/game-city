import type { InstancedMesh } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type RenderObjects from 'three/src/renderers/common/RenderObjects.js';
import { SharedBatchGeometry } from './node-instance-batches.ts';

export function releaseDisposedInstances(renderer: WebGPURenderer) {
  // Three r183 invalidates attributes on geometry disposal but only evicts render objects on material disposal.
  const { _objects: cache } = renderer as unknown as { _objects: Pick<RenderObjects, 'createRenderObject'> };
  const create = cache.createRenderObject.bind(cache);
  cache.createRenderObject = (...args) => {
    const renderObject = create(...args);
    const mesh = renderObject.object as InstancedMesh;
    const onDispose = renderObject.onDispose;
    const release = () => renderObject.dispose();
    const geometry = mesh.geometry;
    const owner = mesh.isInstancedMesh
      ? mesh
      : geometry instanceof SharedBatchGeometry ? geometry : undefined;
    if (!owner) return renderObject;
    const subscribe = (target: { addEventListener(type: 'dispose', listener: () => void): void;
      removeEventListener(type: 'dispose', listener: () => void): void }) => {
      target.addEventListener('dispose', release);
      return () => target.removeEventListener('dispose', release);
    };
    const unsubscribe = subscribe(owner);
    renderObject.onDispose = () => {
      unsubscribe();
      onDispose?.();
    };
    return renderObject;
  };
}
