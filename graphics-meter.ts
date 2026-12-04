import type * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';

const mib = (bytes: number) => (bytes / 2 ** 20).toFixed(1);

function sceneMemory(scene: THREE.Scene) {
  const arrays = new Set<ArrayBufferLike>();
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  if (scene.environment) textures.add(scene.environment);
  const attribute = (value: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => arrays.add(value.array.buffer);
  scene.traverseVisible(object => {
    const mesh = object as THREE.InstancedMesh;
    if (!mesh.geometry?.isBufferGeometry) return;
    for (const value of Object.values(mesh.geometry.attributes)) attribute(value);
    if (mesh.geometry.index) attribute(mesh.geometry.index);
    if (mesh.isInstancedMesh) {
      attribute(mesh.instanceMatrix);
      if (mesh.instanceColor) attribute(mesh.instanceColor);
    }
    if (Array.isArray(mesh.material)) mesh.material.forEach(material => materials.add(material));
    else if (mesh.material) materials.add(mesh.material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
  }
  let geometryBytes = 0;
  for (const buffer of arrays) geometryBytes += buffer.byteLength;
  let textureBytes = 0;
  for (const texture of textures) {
    const image = texture.image as { width?: number; height?: number } | undefined;
    if (image?.width && image.height) {
      textureBytes += image.width * image.height * 4 * (texture.generateMipmaps ? 4 / 3 : 1);
    }
  }
  return { geometryBytes, textureBytes };
}

export class GraphicsMeter {
  private started = 0;
  private frames = 0;

  constructor(
    private readonly element: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer | WebGPURenderer,
    private readonly scene: THREE.Scene,
    private readonly backend: string,
  ) {}

  toggle() {
    this.element.hidden = !this.element.hidden;
    this.started = this.frames = 0;
  }

  sample(now: number) {
    if (this.element.hidden) return;
    if (!this.started) {
      this.started = now;
      return;
    }
    this.frames++;
    const elapsed = now - this.started;
    if (elapsed < 400) return;
    const { render, memory } = this.renderer.info;
    const { geometryBytes, textureBytes } = sceneMemory(this.scene);
    this.element.textContent = [
      `${this.backend}  ·  ${(1000 * this.frames / elapsed).toFixed(1)} FPS  /  ${(elapsed / this.frames).toFixed(1)} ms`,
      `${('drawCalls' in render ? render.drawCalls : render.calls).toLocaleString()} draw calls  /  ${render.triangles.toLocaleString()} triangles`,
      `GPU allocations: ${memory.textures} textures  /  ${memory.geometries} geometries`,
      `Scene memory est.: ${mib(textureBytes)} MiB textures  /  ${mib(geometryBytes)} MiB geometry`,
    ].join('\n');
    this.started = now;
    this.frames = 0;
  }
}
