import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import { boatModel } from './skiff-model.ts';
import { woodTextures } from './textures.ts';
import type { DriveInput } from './vehicle';

export const pier = { start: 429, end: 486, z: -119, halfWidth: 2.4, deck: .16 };
const berth = { x: 482, y: .04, z: -113.1, yaw: Math.PI / 2 };
const hullRadius = 3.38;
const shore = 463;
const reach = 7.2;
const cube = new THREE.BoxGeometry();
const material = (color: number, roughness = 0.72, metalness = 0.06) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const box = (group: THREE.Group, finish: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
  const mesh = new THREE.Mesh(cube, finish);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
};

export function pierModel(scene: THREE.Scene, coastWall: number) {
  const { start, end, z, halfWidth, deck } = pier;
  const group = new THREE.Group();
  const woodTex = woodTextures();
  const timber = new THREE.MeshStandardMaterial({
    color: 0xa6734b,
    map: woodTex?.map ?? null,
    bumpMap: woodTex?.bumpMap ?? null,
    bumpScale: 0.055,
    roughness: 0.82,
    metalness: 0.02,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x5d3d2f,
    map: woodTex?.map ?? null,
    bumpMap: woodTex?.bumpMap ?? null,
    bumpScale: 0.04,
    roughness: 0.86,
    metalness: 0.04,
  });
  const posts = new THREE.MeshStandardMaterial({ color: 0x2c4248, roughness: 0.55, metalness: 0.35 });
  const caps = new THREE.MeshStandardMaterial({
    color: 0xffd794,
    emissive: 0xffbe64,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.2,
  });
  const sign = document.createElement('canvas');
  sign.width = 512;
  sign.height = 128;
  const ink = sign.getContext('2d')!;
  ink.fillStyle = '#183b43';
  ink.fillRect(0, 0, 512, 128);
  ink.strokeStyle = '#f9cd80';
  ink.lineWidth = 4;
  ink.strokeRect(9, 9, 494, 110);
  ink.textAlign = 'center';
  ink.fillStyle = '#ffe3b3';
  ink.font = 'bold 53px sans-serif';
  ink.fillText('SUNWAKE PIER', 256, 70);
  ink.font = 'bold 20px sans-serif';
  ink.fillText('G L A S S R E E F   S T R A N D', 256, 99);
  const signTexture = new THREE.CanvasTexture(sign);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(4.1, 1.025),
    new THREE.MeshStandardMaterial({ map: signTexture, roughness: 0.52, metalness: 0.08 }),
  );
  board.rotation.y = -Math.PI / 2;
  board.position.set(start + .3, 2.78, z);
  board.castShadow = true;
  group.add(board);
  box(group, trim, start + .38, 2.78, z, .14, 1.06, 4.16);
  const deckMesh = box(group, timber, (start + end) / 2, deck - .13, z, end - start, .26, halfWidth * 2);
  deckMesh.castShadow = false;
  const seams = new THREE.InstancedMesh(cube, trim, 113);
  seams.receiveShadow = true;
  const matrix = new THREE.Matrix4().makeScale(.017, .012, halfWidth * 2);
  for (let i = 0; i < seams.count; i++) {
    matrix.setPosition(start + .5 + i * .5, deck, z);
    seams.setMatrixAt(i, matrix);
  }
  group.add(seams);

  for (const side of [-1, 1]) {
    const rail = z + side * (halfWidth - .075);
    box(group, posts, start + .38, 1.26, rail, .17, 2.2, .17);
    for (let x = coastWall; x <= end; x += 4) {
      box(group, posts, x, .13, rail, .23, 2.14, .23);
      box(group, caps, x, 1.23, rail, .25, .09, .25);
    }
    for (const y of [.58, 1.05]) box(group, trim, (coastWall + end) / 2, y, rail, end - coastWall, .09, .13);
  }
  for (const y of [.58, 1.05]) box(group, trim, end, y, z, .13, .09, halfWidth * 2);
  scene.add(group);
}

export function addPierColliders(world: RAPIER.World, coastWall: number) {
  const { start, end, z, halfWidth, deck } = pier;
  const solid = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
  solid((start + end) / 2, deck - .13, z, end - start, .26, halfWidth * 2);
  for (const side of [-1, 1]) {
    solid((coastWall + end) / 2, 1.15, z + side * (halfWidth - .075), end - coastWall, 2.3, .15);
  }
  solid(end, 1.15, z, .15, 2.3, halfWidth * 2);
}

export class Boat {
  readonly label = 'Sunwake Skiff';
  readonly position = new THREE.Vector3();
  readonly body: RAPIER.RigidBody;
  yaw = berth.yaw;
  private readonly model = boatModel();
  private readonly heading = new THREE.Vector3();
  private readonly velocity = new THREE.Vector2();

  constructor(world: RAPIER.World, scene: THREE.Scene) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.2, .44, 2.7), this.body);
    this.reset();
    scene.add(this.model);
  }

  get speed() { return this.velocity.length(); }

  forward() {
    return this.heading.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  step(input: DriveInput, dt: number) {
    const { x, z } = this.position;
    let heading = this.forward();
    const surge = this.velocity.x * heading.x + this.velocity.y * heading.z;
    const drift = (this.velocity.x * heading.z - this.velocity.y * heading.x) * Math.exp(-2.9 * dt);
    const braking = input.handbrake || input.throttle * surge < -1.2;
    const thrust = braking ? 0 : input.throttle * (input.throttle > 0 ? 7.2 : 3.1);
    const speed = THREE.MathUtils.clamp(surge * Math.exp(-(braking ? 3.1 : .36) * dt) + thrust * dt, -6.2, 16);
    const steer = THREE.MathUtils.clamp(surge * .28 + input.throttle * .34, -1, 1);
    this.yaw -= input.steer * steer * 1.1 * dt;
    heading = this.forward();
    this.velocity.set(speed * heading.x + drift * heading.z, speed * heading.z - drift * heading.x);

    let nextX = THREE.MathUtils.clamp(x + this.velocity.x * dt, shore + hullRadius, 740);
    let nextZ = THREE.MathUtils.clamp(z + this.velocity.y * dt, -510, 510);
    const pierEnd = pier.end + hullRadius;
    const clearance = pier.halfWidth + hullRadius;
    if (Math.abs(z - pier.z) < clearance) nextX = Math.max(pierEnd, nextX);
    if (nextX < pierEnd && Math.abs(nextZ - pier.z) < clearance) {
      nextZ = pier.z + (z < pier.z ? -1 : 1) * clearance;
    }
    this.velocity.set((nextX - x) / dt, (nextZ - z) / dt);
    this.position.set(nextX, berth.y, nextZ);
    this.body.setNextKinematicTranslation(this.position);
    this.body.setNextKinematicRotation(this.rotation());
  }

  sync(seconds: number) {
    this.model.position.copy(this.position);
    this.model.position.y += Math.sin(seconds * 2.1) * .082;
    this.model.rotation.set(Math.sin(seconds * 1.5) * .024, this.yaw, Math.cos(seconds * 1.9) * .037, 'YXZ');
  }

  private rotation() {
    return { x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) };
  }

  canBoard(position: THREE.Vector3) {
    return position.x >= pier.start && position.x < pier.end &&
      Math.abs(position.z - pier.z) < pier.halfWidth &&
      Math.abs(position.y - pier.deck) < 1 && this.position.distanceToSquared(position) < reach * reach;
  }

  exit(physics: Physics) {
    const spot = new THREE.Vector3(THREE.MathUtils.clamp(this.position.x, shore, pier.end - 1),
      pier.deck + .05, pier.z + Math.sign(this.position.z - pier.z) * 1.2);
    return this.canBoard(spot) && physics.exitIsClear(spot, this.body) ? spot : null;
  }

  moor() {
    this.velocity.set(0, 0);
  }

  reset() {
    this.position.set(berth.x, berth.y, berth.z);
    this.yaw = berth.yaw;
    this.moor();
    this.body.setTranslation(this.position, true);
    this.body.setRotation(this.rotation(), true);
    this.sync(0);
  }
}
