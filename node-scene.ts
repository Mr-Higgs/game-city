import * as THREE from 'three';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { MeshStandardNodeMaterial, PMREMGenerator, type NodeBuilder, type WebGPURenderer } from 'three/webgpu';
import {
  Fn, attribute, diffuseColor, dot, float, floor, fract, instancedBufferAttribute, materialReference, max, mix, normalView,
  positionView, positionWorld, reference, sin, smoothstep, step, texture, uv, varying, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { oceanNode, environmentNode, rainNode, skyNode } from './scene-atmosphere-nodes.ts';
import type { SceneLighting, SceneMaterials, SceneShadows } from './scene-materials.ts';
import { cascadeSplits, shadowSettings } from './cascade-shadows.ts';
import { batchMatrixColumn } from './node-instance-batches.ts';

function surface<T extends MeshStandardNodeMaterial>(legacy: THREE.MeshStandardMaterial, material: T) {
  const { name, color, map, normalMap, roughnessMap, emissiveMap, emissive, emissiveIntensity, metalness,
    roughness, envMapIntensity, shadowSide, normalScale } = legacy;
  material.setValues({ name, color, map, normalMap, roughnessMap, emissiveMap, emissive, emissiveIntensity, metalness,
    roughness, envMapIntensity, shadowSide, normalScale });
  return material;
}

function surfaceNormal(map: THREE.Texture, atlas: ReturnType<typeof vec2>) {
  const n = normalView;
  const q1 = positionView.dFdy().cross(n);
  const q0 = n.cross(positionView.dFdx());
  const dx = atlas.dFdx();
  const dy = atlas.dFdy();
  const tangent = q1.mul(dx.x).add(q0.mul(dy.x));
  const bitangent = q1.mul(dx.y).add(q0.mul(dy.y));
  const det = max(dot(tangent, tangent), dot(bitangent, bitangent));
  const scale = det.equal(0).select(float(0), det.inverseSqrt());
  const sample = texture(map, atlas).rgb.mul(2).sub(1);
  const xy = sample.xy.mul(vec2(materialReference('normalScale', 'vec2')));
  return tangent.mul(xy.x).add(bitangent.mul(xy.y)).mul(scale).add(n.mul(sample.z)).normalize();
}

const facadeKey = (bay: THREE.Vector2) => varying(Fn((builder: NodeBuilder) => {
  const mesh = builder.object as THREE.InstancedMesh;
  const matrix = mesh.isInstancedMesh && new THREE.InstancedInterleavedBuffer(mesh.instanceMatrix.array, 16, 1);
  const column = (i: number) => matrix ? vec4(instancedBufferAttribute(matrix, 'vec4', 16, i * 4)) : batchMatrixColumn(i);
  const meters = vec2(column(0).xyz.length(), column(1).xyz.length());
  const phase = floor(column(2).xyz.length().mul(7));
  const bays = max(vec2(1), floor(meters.div(vec2(bay.x, bay.y)).add(.5)));
  const atlas = uv().mul(bays).add(vec2(phase, floor(phase.mul(.71)))).mul(.25);
  const translation = column(3);
  return vec4(atlas, translation.xz.add(vec2(phase, translation.y)));
})());

class FacadeNodeMaterial extends MeshStandardNodeMaterial {
  facadeColor: ReturnType<typeof vec3> | null = null;

  override setupDiffuseColor(builder: NodeBuilder) {
    super.setupDiffuseColor(builder);
    if (this.facadeColor) diffuseColor.rgb.assign(this.facadeColor);
  }
}

export const nodeSceneMaterials: SceneMaterials = {
  sky: skyNode,
  ocean: oceanNode,
  rain: rainNode,
  facade(legacy, style, windows, nightSeed) {
    const material = surface(legacy, new FacadeNodeMaterial());
    const bay = new THREE.Vector2(style === 'lobby' ? 3.2 : style === 'lago' ? 3.9 : 2.65,
      style === 'lobby' ? 3.2 : style === 'lago' ? 4.8 : 3.35);
    const key = facadeKey(bay);
    const atlas = key.xy;
    const roughnessMap = legacy.roughnessMap && texture(legacy.roughnessMap, atlas);
    const color = legacy.map ? texture(legacy.map, atlas) : vec4(1);
    const tint = Fn((builder: NodeBuilder) => (builder.object as THREE.InstancedMesh).isInstancedMesh
      ? varyingProperty('vec3', 'vInstanceColor') : attribute<'vec3'>('color', 'vec3'))();
    material.facadeColor = vec3(color.rgb.mul(roughnessMap ? mix(vec3(1), tint, roughnessMap.b) : tint));
    if (legacy.normalMap) material.normalNode = surfaceNormal(legacy.normalMap, atlas);
    if (roughnessMap) {
      material.roughnessNode = float(materialReference('roughness', 'float')).mul(roughnessMap.g);
      material.metalnessNode = float(materialReference('metalness', 'float')).mul(mix(.08, 1, roughnessMap.r));
    }
    if (legacy.emissiveMap) {
      const pane = floor(atlas.mul(4)).add(key.zw.mul(3.17)).add(reference('value', 'float', nightSeed));
      const occupancy = fract(sin(dot(pane, vec2(12.9898, 78.233))).mul(43758.5453));
      const threshold = occupancy.mul(.47);
      material.emissiveNode = vec3(materialReference('emissive', 'color')).mul(float(materialReference('emissiveIntensity', 'float')))
        .mul(texture(legacy.emissiveMap, atlas).rgb).mul(step(.18, occupancy))
        .mul(smoothstep(threshold, threshold.add(.28), reference('value', 'float', windows)));
    }
    return material;
  },
  street(legacy, period, wetness) {
    const material = surface(legacy, new MeshStandardNodeMaterial());
    const p = positionWorld.xz;
    const atlas = vec2(p.x, p.y.negate()).div(period);
    const color = legacy.map ? texture(legacy.map, atlas) : vec4(1);
    const roughness = float(materialReference('roughness', 'float')).mul(legacy.roughnessMap ? texture(legacy.roughnessMap, atlas).g : 1);
    const metalness = float(materialReference('metalness', 'float'));
    const wet = wetness && reference('value', 'float', wetness);
    if (wet) {
      const active = wet.greaterThan(.01).select(wet, float(0));
      const cell = p.mul(vec2(.63, .9));
      const basin = sin(cell.x.add(cell.y.cos().mul(1.5))).mul(.22)
        .add(sin(cell.y.mul(.83).add(cell.x.mul(.43))).mul(.19))
        .add(sin(cell.x.mul(3.1).sub(cell.y.mul(2.6))).mul(.09)).add(.50);
      const puddles = smoothstep(.68, .77, basin.add(active.sub(1).mul(.56))).mul(active);
      material.colorNode = vec4(color.rgb.mul(active.mul(.28).add(puddles.mul(.24)).oneMinus()), color.a);
      material.roughnessNode = mix(mix(roughness, .21, active.mul(.73)), .045, puddles);
      material.metalnessNode = mix(metalness, .52, puddles);
    } else {
      material.colorNode = color;
      material.roughnessNode = roughness;
    }
    if (legacy.normalMap) material.normalNode = surfaceNormal(legacy.normalMap, atlas);
    return material;
  },
};

class CityCSMShadowNode extends CSMShadowNode {
  private disposed = false;

  override dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const light of this.lights) light.shadow?.dispose();
    super.dispose();
  }
}

export class NodeCascadeShadows implements SceneShadows {
  private light?: THREE.DirectionalLight;
  private shadow?: CSMShadowNode;
  private shadowSize = 0;

  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) { this.scene = scene; }

  configure(cascades: number, shadowSize: number) {
    if (this.shadow?.cascades === cascades && shadowSize === this.shadowSize) {
      if (this.shadow.camera) this.shadow.updateFrustums();
      return;
    }
    if (this.light) {
      this.shadow?.dispose();
      this.scene.remove(this.light, this.light.target);
      this.light.dispose();
    }
    const light = this.light = new THREE.DirectionalLight();
    const settings = shadowSettings;
    light.castShadow = true;
    light.shadow.bias = settings.shadowBias;
    light.shadow.normalBias = settings.normalBias;
    light.shadow.camera.near = settings.lightNear;
    light.shadow.camera.far = settings.lightFar;
    light.shadow.mapSize.set(shadowSize, shadowSize);
    this.shadowSize = shadowSize;
    this.shadow = new CityCSMShadowNode(light, {
      cascades, maxFar: settings.maxFar, mode: 'custom', lightMargin: settings.lightMargin, customSplitsCallback: cascadeSplits,
    });
    Object.assign(light.shadow, { shadowNode: this.shadow });
    this.scene.add(light, light.target);
  }

  update(direction: THREE.Vector3, color: THREE.Color, intensity: number, prepare: (material: THREE.Material) => void) {
    if (!this.light) return;
    this.light.position.copy(direction);
    this.light.color.copy(color);
    this.light.intensity = intensity;
    this.scene.traverseVisible(object => {
      const material = (object as THREE.Mesh).material;
      if (Array.isArray(material)) material.forEach(prepare);
      else if (material) prepare(material);
    });
  }
}

export function nodeSceneLighting(renderer: WebGPURenderer, scene: THREE.Scene): SceneLighting {
  if (!renderer.hasInitialized()) throw new Error('Initialize the renderer before creating node scene lighting.');
  return {
    materials: nodeSceneMaterials,
    shadows: new NodeCascadeShadows(scene),
    environment() {
      const pmrem = new PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), environmentNode());
      envScene.add(dome);
      const target = pmrem.fromScene(envScene, .035);
      dome.geometry.dispose();
      dome.material.dispose();
      pmrem.dispose();
      return target.texture;
    },
  };
}
