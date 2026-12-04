import type { InstancedMesh } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type RenderObjects from 'three/src/renderers/common/RenderObjects.js';

export function releaseDisposedInstances(renderer: WebGPURenderer) {
  // Three r183 invalidates attributes on geometry disposal but only evicts render objects on material disposal.
  const { _objects: cache } = renderer as unknown as { _objects: Pick<RenderObjects, 'createRenderObject'> };
  const create = cache.createRenderObject.bind(cache);
  cache.createRenderObject = (...args) => {
    const renderObject = create(...args);
    const mesh = renderObject.object as InstancedMesh;
    if (!mesh.isInstancedMesh) return renderObject;

    const onDispose = renderObject.onDispose;
    const release = () => renderObject.dispose();
    mesh.addEventListener('dispose', release);
    renderObject.onDispose = () => {
      mesh.removeEventListener('dispose', release);
      onDispose?.();
    };
    return renderObject;
  };
}
