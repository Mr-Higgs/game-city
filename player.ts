import * as THREE from 'three';
import { CAPSULE_BASE, Physics, STEP } from './physics';
import { contactShadowTexture } from './textures.ts';

const unit = new THREE.BoxGeometry();
const round = new THREE.CapsuleGeometry(.5, .5, 4, 14);
const cloth = new THREE.MeshStandardMaterial({ color: 0xd97d48, roughness: 0.84, metalness: 0.02 });
const seam = new THREE.MeshStandardMaterial({ color: 0xeee0cc, roughness: 0.78, metalness: 0.02 });
const trousers = new THREE.MeshStandardMaterial({ color: 0x314a5c, roughness: 0.88, metalness: 0.02 });
const dark = new THREE.MeshStandardMaterial({ color: 0x1e2830, roughness: 0.55, metalness: 0.12 });
const shades = new THREE.MeshPhysicalMaterial({ color: 0x0e1318, roughness: 0.08, metalness: 0.25, clearcoat: 1.0, envMapIntensity: 1.5 });
const skin = new THREE.MeshStandardMaterial({ color: 0xb07357, roughness: 0.68, metalness: 0.0 });
const hair = new THREE.MeshStandardMaterial({ color: 0x2c2220, roughness: 0.9, metalness: 0.02 });
const wardrobe = new Map<number, THREE.MeshStandardMaterial>();

function piece(parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function pivot(parent: THREE.Group, x: number, y: number, z: number) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

export class Avatar {
  readonly group = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly arms: THREE.Group[] = [];
  private readonly legs: THREE.Group[] = [];
  private cycle = 0;
  private gait = 0;
  private yaw: number;

  constructor(yaw: number, color?: number) {
    this.yaw = yaw;
    let top = cloth;
    if (color !== undefined) {
      if (!wardrobe.has(color)) wardrobe.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.84, metalness: 0.02 }));
      top = wardrobe.get(color)!;
    }
    this.group.add(this.rig);
    // Hips / belt
    piece(this.rig, round, trousers, 0, .88, 0, .37, .2, .25);
    piece(this.rig, unit, dark, 0, .96, 0, .37, .04, .25);
    // Torso & shirt collar / back seam
    piece(this.rig, round, top, 0, 1.19, 0, .5, .46, .27);
    piece(this.rig, unit, seam, 0, 1.26, .135, .28, .035, .02);
    piece(this.rig, unit, dark, 0, 1.2, -.138, .028, .3, .02);
    // Neck, head & hair
    piece(this.rig, round, skin, 0, 1.45, 0, .12, .13, .12);
    piece(this.rig, round, skin, 0, 1.61, -.004, .245, .21, .24);
    piece(this.rig, round, hair, 0, 1.7, .025, .255, .12, .23);
    for (const side of [-1, 1]) {
      // Glossy coastal sunglasses
      piece(this.rig, unit, shades, side * .054, 1.62, -.118, .068, .038, .026);
      const arm = pivot(this.rig, side * .245, 1.38, 0);
      arm.rotation.z = side * .12;
      piece(arm, round, top, 0, -.15, 0, .132, .255, .14);
      piece(arm, round, skin, 0, -.36, 0, .1, .15, .105);
      this.arms.push(arm);
      const leg = pivot(this.rig, side * .102, .82, 0);
      piece(leg, round, trousers, 0, -.34, 0, .175, .505, .195);
      piece(leg, unit, dark, 0, -.755, -.048, .16, .11, .31);
      piece(leg, unit, seam, 0, -.797, -.048, .165, .03, .318);
      this.legs.push(leg);
    }
  }

  pose(position: THREE.Vector3, targetYaw: number, moving: number, grounded: boolean, dt: number) {
    this.yaw += Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw)) * (1 - Math.exp(-16 * dt));
    this.group.position.copy(position);
    this.rig.rotation.y = this.yaw;
    this.gait = THREE.MathUtils.damp(this.gait, Math.min(1, moving / 4.6), 12, dt);
    this.cycle += dt * (6 + moving * .65);
    this.rig.position.y = grounded ? Math.abs(Math.sin(this.cycle)) * .057 * this.gait : 0;
    this.rig.rotation.x = -.08 * this.gait;
    for (let i = 0; i < 2; i++) {
      const swing = Math.sin(this.cycle + i * Math.PI) * this.gait;
      this.arms[i].rotation.x = grounded ? -.78 * swing : -.82;
      this.legs[i].rotation.x = grounded ? .73 * swing : i ? -.33 : .49;
    }
  }
}

export class Player {
  readonly position = new THREE.Vector3();
  yaw = .11;
  pitch = .36;
  private readonly avatar = new Avatar(this.yaw);
  private readonly cameraAim = new THREE.Vector3();
  private readonly cameraRay = new THREE.Vector3();
  private readonly shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4),
    new THREE.MeshBasicMaterial({
      color: 0x0c141a,
      map: contactShadowTexture() ?? null,
      transparent: true,
      opacity: .42,
      depthWrite: false,
    }));
  private readonly physics: Physics;
  private facing = this.yaw;
  private accumulator = 0;
  private speed = 0;
  private vx = 0;
  private vz = 0;

  get movementSpeed() { return this.speed; }

  constructor(physics: Physics, scene: THREE.Scene) {
    this.physics = physics;
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.y = .67;
    scene.add(this.avatar.group, this.shadow);
    this.readPosition();
  }

  look(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy, -.065, .92);
  }

  jump() {
    this.physics.queueJump();
  }

  setOnFoot(position: THREE.Vector3 | null, yaw = this.yaw) {
    this.physics.setOnFoot(position);
    this.avatar.group.visible = this.shadow.visible = position !== null;
    this.vx = this.vz = 0;
    this.speed = 0;
    if (position) {
      this.yaw = this.facing = yaw;
      this.readPosition();
    }
  }

  private readPosition() {
    const { x, y, z } = this.physics.translation();
    this.position.set(x, y - CAPSULE_BASE, z);
  }

  update(dt: number, right: number, forward: number, running: boolean, beforeStep?: () => void) {
    const len = Math.hypot(right, forward) || 1;
    const pace = running ? 8.8 : 4.55;
    const wantX = (Math.cos(this.yaw) * right - Math.sin(this.yaw) * forward) * pace / len;
    const wantZ = (-Math.sin(this.yaw) * right - Math.cos(this.yaw) * forward) * pace / len;
    if (right || forward) this.facing = Math.atan2(-wantX, -wantZ);
    this.accumulator += dt;
    while (this.accumulator >= STEP) {
      const damping = this.physics.grounded ? 16 : 6;
      this.vx = THREE.MathUtils.damp(this.vx, wantX, damping, STEP);
      this.vz = THREE.MathUtils.damp(this.vz, wantZ, damping, STEP);
      this.speed = this.physics.step(this.vx, this.vz, beforeStep);
      this.accumulator -= STEP;
    }
    this.readPosition();
    this.avatar.pose(this.position, this.facing, this.speed, this.physics.grounded, dt);
    this.shadow.position.set(this.position.x, .097, this.position.z);
    this.shadow.material.opacity = .24 / (1 + 1.6 * this.position.y);
  }

  camera(camera: THREE.PerspectiveCamera) {
    this.cameraAim.copy(this.position);
    this.cameraAim.y += 1.18;
    const horizontal = Math.cos(this.pitch);
    this.cameraRay.set(
      Math.sin(this.yaw) * horizontal + .105 * Math.cos(this.yaw),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * horizontal - .105 * Math.sin(this.yaw),
    ).normalize();
    const backed = this.physics.cameraDistance(this.cameraAim, this.cameraRay, 5.35);
    camera.position.copy(this.cameraAim).addScaledVector(this.cameraRay, backed);
    this.cameraAim.x -= Math.sin(this.yaw) * .78;
    this.cameraAim.z -= Math.cos(this.yaw) * .78;
    camera.lookAt(this.cameraAim);
  }
}
