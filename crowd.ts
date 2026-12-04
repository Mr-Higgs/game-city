import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import basisJs from 'three/addons/libs/basis/basis_transcoder.js?url';
import basisWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url';
import { bodyCount, crowdAppearance, crowdTier, variantCount } from './crowd-profile.ts';
import { crowdBatchMaterial } from './crowd-material.ts';

const maximumCrowd = 150;
const axisX = new THREE.Vector3(1, 0, 0);
const axisY = new THREE.Vector3(0, 1, 0);
const axisZ = new THREE.Vector3(0, 0, 1);
const rotation = new THREE.Quaternion();

function bodyName(index: number) {
  return `crowd_${String(index).padStart(2, '0')}`;
}

type Joint = {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  pitch: THREE.Vector3;
  yaw: THREE.Vector3;
  roll: THREE.Vector3;
};

function joint(root: THREE.Object3D, name: string): Joint {
  const bone = findBone(root, name);
  if (!bone) throw new Error(`Crowd rig is missing ${name}`);
  const inverse = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
  return {
    bone, rest: bone.quaternion.clone(), pitch: axisX.clone().applyQuaternion(inverse),
    yaw: axisY.clone().applyQuaternion(inverse), roll: axisZ.clone().applyQuaternion(inverse),
  };
}

function findBone(root: THREE.Object3D, name: string) {
  let bone: THREE.Bone | undefined;
  root.traverse(child => {
    if (child instanceof THREE.Bone && child.userData.name === name) bone = child;
  });
  return bone;
}

function turn(j: Joint, pitch: number, yaw = 0, roll = 0) {
  j.bone.quaternion.copy(j.rest).multiply(rotation.setFromAxisAngle(j.pitch, pitch));
  if (yaw) j.bone.quaternion.multiply(rotation.setFromAxisAngle(j.yaw, yaw));
  if (roll) j.bone.quaternion.multiply(rotation.setFromAxisAngle(j.roll, roll));
}

class NearWalker {
  readonly model: THREE.Object3D;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly hips: Joint;
  private readonly chest: Joint;
  private readonly head: Joint;
  private readonly limbs: { arm: Joint; forearm: Joint; thigh: Joint; calf: Joint; foot: Joint }[];

  constructor(source: THREE.Object3D) {
    this.model = clone(source);
    this.model.updateMatrixWorld(true);
    let mesh: THREE.SkinnedMesh | undefined;
    this.model.traverse(child => {
      if (!(child instanceof THREE.SkinnedMesh)) return;
      mesh = child;
      child.castShadow = true;
      child.receiveShadow = true;
      if (!child.boundingSphere) {
        const geometry = child.geometry;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        child.boundingSphere = geometry.boundingSphere!.clone();
        child.boundingSphere.radius += .35;
      }
    });
    if (!mesh) throw new Error('Crowd near model is missing its skinned mesh');
    this.mesh = mesh;
    this.hips = joint(this.model, 'pelvis');
    this.chest = joint(this.model, 'spine_02');
    this.head = joint(this.model, 'head');
    this.limbs = ['l', 'r'].map(side => ({
      arm: joint(this.model, `upperarm_${side}`), forearm: joint(this.model, `lowerarm_${side}`),
      thigh: joint(this.model, `thigh_${side}`), calf: joint(this.model, `calf_${side}`),
      foot: joint(this.model, `foot_${side}`),
    }));
  }

  pose(phase: number, elapsed: number, speed: number, cadence: number) {
    const motion = THREE.MathUtils.smoothstep(speed, .04, 1.2);
    const run = THREE.MathUtils.smoothstep(speed, 2, 5.2);
    const swing = Math.sin(phase) * motion;
    const idle = Math.sin(elapsed * cadence * 1.4) * (1 - motion);
    turn(this.hips, 0, swing * .10, idle * .035 + swing * .035);
    turn(this.chest, .04 + run * .18 + idle * .028, -swing * .20);
    turn(this.head, -.04 - run * .10, idle * .20, idle * .07);
    this.limbs.forEach(({ arm, forearm, thigh, calf, foot }, i) => {
      const side = i ? -1 : 1;
      const stride = side * swing;
      const knee = Math.max(0, -side * Math.cos(phase)) * motion * (.42 + .68 * run);
      turn(arm, -stride * (.28 + .34 * run), 0, -side * (.55 + idle * .025));
      turn(forearm, -.12 - run * .70 - Math.max(0, stride) * .15);
      turn(thigh, stride * (.34 + .32 * run) - knee * .40);
      turn(calf, knee);
      turn(foot, -stride * .12 - knee * .42);
    });
  }

  dispose() {
    this.mesh.skeleton.dispose();
  }
}

type Batch = { mesh: THREE.InstancedMesh; local: THREE.Matrix4 };
type Kit = { near: THREE.Object3D[][]; batches: Batch[][] };

function batch(root: THREE.Object3D, name: string, materialFor: ReturnType<typeof crowdBatchMaterial>) {
  const part = root.getObjectByName(name);
  const primitive = part instanceof THREE.Mesh ? part : part?.children.find(child => child instanceof THREE.Mesh);
  if (!(primitive instanceof THREE.Mesh) || primitive instanceof THREE.SkinnedMesh) {
    throw new Error(`Crowd kit is missing static LOD ${name}`);
  }
  const material = Array.isArray(primitive.material) ? primitive.material.map(materialFor) : materialFor(primitive.material);
  const instances = new THREE.InstancedMesh(primitive.geometry, material, maximumCrowd);
  instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instances.frustumCulled = false;
  instances.receiveShadow = true;
  instances.count = 0;
  return { mesh: instances, local: primitive.matrixWorld.clone() };
}

async function loadCrowd(renderer: THREE.WebGLRenderer | WebGPURenderer): Promise<Kit> {
  const manager = new THREE.LoadingManager().setURLModifier(url => {
    if (url === 'basis_transcoder.js') return basisJs;
    if (url === 'basis_transcoder.wasm') return basisWasm;
    return url;
  });
  const ktx2 = new KTX2Loader(manager).setWorkerLimit(1).detectSupport(renderer);
  try {
    const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}crowd/pedestrians.glb`);
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) return;
      child.material.transparent = false;
      child.material.alphaTest = .35;
      child.material.alphaToCoverage = true;
    });
    const near = Array.from({ length: bodyCount }, (_, index) => Array.from({ length: variantCount }, (_, style) => {
      const source = scene.getObjectByName(`${bodyName(index)}_${style}`);
      if (!source) throw new Error(`Crowd kit is missing body ${index}, variant ${style}`);
      return source;
    }));
    const materialFor = crowdBatchMaterial(renderer.coordinateSystem);
    return { near, batches: ['mid', 'far'].map(tier =>
      Array.from({ length: bodyCount }, (_, index) => batch(scene, `${bodyName(index)}_${tier}`, materialFor))) };
  } finally {
    ktx2.dispose();
  }
}

export class CrowdWalker {
  readonly appearance: ReturnType<typeof crowdAppearance>;
  tier = 2;
  near?: NearWalker;
  elapsed: number;
  phase: number;
  yaw = 0;
  speed = 0;

  constructor(seed: number) {
    this.appearance = crowdAppearance(seed);
    this.elapsed = this.appearance.phase;
    this.phase = this.appearance.phase;
  }

  dispose() {
    this.near?.model.removeFromParent();
    this.near?.dispose();
  }
}

export class Crowd {
  private kit?: Kit;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly orientation = new THREE.Quaternion();
  private readonly heading = new THREE.Quaternion();

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer | WebGPURenderer) {
    void loadCrowd(renderer).then(kit => {
      this.kit = kit;
      for (const tier of kit.batches) for (const { mesh } of tier) this.scene.add(mesh);
    }).catch(error => console.warn('MPFB crowd unavailable; using procedural pedestrians', error));
  }

  get ready() {
    return this.kit !== undefined;
  }

  begin() {
    for (const tier of this.kit?.batches ?? []) for (const { mesh } of tier) mesh.count = 0;
  }

  draw(walker: CrowdWalker, anchor: THREE.Group, eye: THREE.Vector3, yaw: number, speed: number, dt: number, near: boolean) {
    if (!this.kit) return false;
    const { appearance } = walker;
    walker.tier = near ? 0 : Math.max(1, crowdTier(anchor.position.distanceToSquared(eye), walker.tier));
    const turn = Math.atan2(Math.sin(yaw - walker.yaw), Math.cos(yaw - walker.yaw));
    walker.yaw += turn * (1 - Math.exp(-16 * dt));
    walker.elapsed += dt;
    walker.speed = THREE.MathUtils.damp(walker.speed, speed, 13, dt);
    const motion = THREE.MathUtils.smoothstep(walker.speed, .04, 1.2);
    walker.phase += dt * Math.PI * 2 * (.84 + walker.speed * .23) * appearance.cadence * motion;
    this.position.copy(anchor.position);
    this.position.y += motion * .024 * (1 - Math.cos(2 * walker.phase));
    this.orientation.copy(anchor.quaternion).multiply(this.heading.setFromAxisAngle(axisY, walker.yaw + Math.PI));
    if (walker.tier === 0) {
      if (!walker.near) {
        walker.near = new NearWalker(this.kit.near[appearance.body][appearance.style]);
        this.scene.add(walker.near.model);
      }
      const { model } = walker.near;
      model.visible = true;
      model.position.copy(this.position);
      model.quaternion.copy(this.orientation);
      model.scale.setScalar(appearance.height);
      walker.near.pose(walker.phase, walker.elapsed, walker.speed, appearance.cadence);
    } else {
      if (walker.near) walker.near.model.visible = false;
      const { mesh, local } = this.kit.batches[walker.tier - 1][appearance.body];
      const sway = Math.sin(walker.phase) * motion * .035;
      this.orientation.multiply(this.heading.setFromAxisAngle(axisZ, sway));
      mesh.setMatrixAt(mesh.count++, this.matrix.compose(this.position, this.orientation, this.scale.setScalar(appearance.height))
        .multiply(local));
    }
    return true;
  }

  end() {
    for (const tier of this.kit?.batches ?? []) {
      for (const { mesh } of tier) {
        mesh.visible = mesh.count > 0;
        if (mesh.visible) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }
}
