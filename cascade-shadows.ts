import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';

type Hooks = Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'>;

export const shadowSettings = {
  maxFar: 108, shadowBias: -.00015, lightNear: .5, lightFar: 250, lightMargin: 72, normalBias: .035,
};

export function cascadeSplits(count: number, _near: number, far: number, breaks: number[]) {
  if (count === 3) breaks.push(18 / far, 44 / far);
  if (count === 2) breaks.push(29 / far);
  breaks.push(1);
}

export class CascadeShadows {
  private csm?: CSM;
  private readonly hooks = new Map<THREE.Material, Hooks>();
  private readonly lastCamera = new THREE.Vector3();
  private readonly lastDirection = new THREE.Vector3();
  private readonly cached = Array.from({ length: 3 }, () => ({
    position: new THREE.Vector3(), target: new THREE.Vector3(),
  }));
  private frame = 0;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
  }

  configure(cascades: number, shadowSize: number) {
    this.frame = 0;
    if (this.csm?.cascades === cascades && this.csm.shadowMapSize === shadowSize) {
      this.csm.updateFrustums();
      return;
    }
    if (this.csm) {
      for (const light of this.csm.lights) light.shadow.dispose();
      this.csm.remove();
      this.csm.dispose();
      for (const [material, hooks] of this.hooks) {
        Object.assign(material, hooks);
        material.dispose();
      }
      this.hooks.clear();
    }
    this.csm = new CSM({
      parent: this.scene, camera: this.camera, cascades, shadowMapSize: shadowSize,
      ...shadowSettings, mode: 'custom', customSplitsCallback: cascadeSplits,
    });
    for (const light of this.csm.lights) {
      light.shadow.normalBias = shadowSettings.normalBias;
      light.shadow.autoUpdate = false;
    }
  }

  update(direction: THREE.Vector3, color: THREE.Color, intensity: number, prepareMaterial: (material: THREE.Material) => void) {
    const csm = this.csm;
    if (!csm) return;
    const prepare = (material: THREE.Material) => {
      prepareMaterial(material);
      this.attach(material, csm);
    };
    this.scene.traverseVisible(object => {
      const material = (object as THREE.Mesh).material;
      if (!material) return;
      if (Array.isArray(material)) material.forEach(prepare);
      else prepare(material);
    });
    this.camera.updateMatrixWorld();
    const refresh = this.frame === 0 || this.lastCamera.distanceToSquared(this.camera.position) > 15 ** 2
      || this.lastDirection.dot(direction) < .997;
    this.lastCamera.copy(this.camera.position);
    this.lastDirection.copy(direction);
    csm.lightDirection.copy(direction).negate();
    csm.update();
    csm.lights.forEach((light, index) => {
      light.color.copy(color);
      light.intensity = intensity;
      const cache = this.cached[index];
      if (refresh || this.frame % (index + 1) === 0) {
        cache.position.copy(light.position);
        cache.target.copy(light.target.position);
        light.shadow.needsUpdate = true;
      } else {
        light.position.copy(cache.position);
        light.target.position.copy(cache.target);
      }
    });
    this.frame++;
  }

  private attach(material: THREE.Material, csm: CSM) {
    if (!(material as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(material as THREE.MeshLambertMaterial).isMeshLambertMaterial
      && !(material as THREE.MeshPhongMaterial).isMeshPhongMaterial) return;
    if (this.hooks.has(material)) return;
    const { onBeforeCompile, customProgramCacheKey } = material;
    const key = material.customProgramCacheKey();
    this.hooks.set(material, { onBeforeCompile, customProgramCacheKey });
    csm.setupMaterial(material);
    const cascadeCompile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      onBeforeCompile.call(this, shader, renderer);
      cascadeCompile.call(this, shader, renderer);
    };
    material.customProgramCacheKey = () => `${key}|csm:${csm.cascades}`;
    material.needsUpdate = true;
  }
}
