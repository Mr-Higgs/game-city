import * as THREE from 'three';
import { NodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { depth, Discard, Fn, normalView, screenUV, texture, uniform, vec4 } from 'three/tsl';
import { reflectionStrength } from './render-reflections.ts';
import { SharedBatchGeometry, batchPosition } from './node-instance-batches.ts';

export class NodeGlossyMask {
  readonly target = new THREE.RenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  private readonly scene = new THREE.Scene();
  private readonly clear = Object.assign(new THREE.Color(), { a: 1 });
  private readonly proxies = new WeakMap<THREE.Mesh, THREE.Mesh>();
  private readonly material = new NodeMaterial();
  private readonly cityMaterial = new NodeMaterial();

  constructor(sceneDepth: THREE.DepthTexture) {
    const strength = uniform(0).onObjectUpdate(({ object }) => object?.userData.reflectionStrength ?? 0);
    this.material.fragmentNode = Fn(() => {
      const base = texture(sceneDepth, screenUV).r;
      Discard(depth.greaterThan(base.add(.000006)));
      return vec4(normalView.mul(.5).add(.5), strength);
    })();
    this.cityMaterial.fragmentNode = this.material.fragmentNode;
    this.cityMaterial.positionNode = batchPosition;
  }

  render(renderer: WebGPURenderer, source: THREE.Scene, camera: THREE.Camera, wetness: number, wetOnly: boolean) {
    this.scene.clear();
    source.traverseVisible(object => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const strength = reflectionStrength(mesh.material, wetness, wetOnly);
      if (!strength) return;
      let proxy = this.proxies.get(mesh);
      if (!proxy) {
        if (mesh.isInstancedMesh) {
          const instance = new THREE.InstancedMesh(mesh.geometry, this.material, 0);
          instance.instanceMatrix = mesh.instanceMatrix;
          instance.boundingSphere = mesh.boundingSphere;
          const dispose = () => {
            mesh.removeEventListener('dispose', dispose);
            instance.removeFromParent();
            instance.dispose();
            this.proxies.delete(mesh);
          };
          mesh.addEventListener('dispose', dispose);
          proxy = instance;
        } else if (mesh.geometry instanceof SharedBatchGeometry) {
          const geometry = mesh.geometry;
          const cityProxy = new THREE.Mesh(geometry, this.cityMaterial);
          const dispose = () => {
            geometry.removeEventListener('dispose', dispose);
            cityProxy.removeFromParent();
            this.proxies.delete(mesh);
          };
          geometry.addEventListener('dispose', dispose);
          proxy = cityProxy;
        } else proxy = new THREE.Mesh(mesh.geometry, this.material);
        proxy.matrixAutoUpdate = false;
        this.proxies.set(mesh, proxy);
      }
      if (mesh.isInstancedMesh) (proxy as THREE.InstancedMesh).count = mesh.count;
      proxy.userData.reflectionStrength = strength;
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
      this.scene.add(proxy);
    });
    renderer.getClearColor(this.clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    renderer.setClearColor(this.clear, alpha);
  }
}
