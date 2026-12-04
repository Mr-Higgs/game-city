import * as THREE from 'three';
import { CAPSULE_BASE, Physics, STEP } from './physics';

const unit = new THREE.BoxGeometry();
const round = new THREE.CapsuleGeometry(.5, .5, 2, 6);
const cloth = new THREE.MeshLambertMaterial({ color: 0xe18953 });
const seam = new THREE.MeshLambertMaterial({ color: 0xf4b480 });
const trousers = new THREE.MeshLambertMaterial({ color: 0x3b5666 });
const dark = new THREE.MeshLambertMaterial({ color: 0x24313b });
const skin = new THREE.MeshLambertMaterial({ color: 0xab6c51 });
const hair = new THREE.MeshLambertMaterial({ color: 0x382b2b });
const wardrobe = new Map<number, THREE.MeshLambertMaterial>();

function piece(parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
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
      if (!wardrobe.has(color)) wardrobe.set(color, new THREE.MeshLambertMaterial({ color }));
      top = wardrobe.get(color)!;
    }
    this.group.add(this.rig);
    piece(this.rig, unit, trousers, 0, .88, 0, .38, .2, .26);
    piece(this.rig, round, top, 0, 1.19, 0, .53, .46, .28);
    piece(this.rig, unit, seam, 0, 1.25, .143, .31, .045, .027);
    piece(this.rig, unit, dark, 0, 1.2, -.147, .032, .31, .025);
    piece(this.rig, round, skin, 0, 1.45, 0, .125, .13, .125);
    piece(this.rig, round, skin, 0, 1.61, -.004, .26, .21, .255);
    piece(this.rig, round, hair, 0, 1.7, .027, .27, .12, .24);
    for (const side of [-1, 1]) {
      piece(this.rig, unit, dark, side * .055, 1.62, -.124, .07, .042, .03);
      const arm = pivot(this.rig, side * .255, 1.38, 0);
      arm.rotation.z = side * .14;
      piece(arm, round, top, 0, -.15, 0, .14, .255, .15);
      piece(arm, round, skin, 0, -.36, 0, .108, .148, .11);
      this.arms.push(arm);
      const leg = pivot(this.rig, side * .104, .82, 0);
      piece(leg, round, trousers, 0, -.34, 0, .184, .505, .205);
      piece(leg, unit, dark, 0, -.755, -.051, .17, .115, .32);
      piece(leg, unit, seam, 0, -.797, -.051, .175, .031, .326);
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
  private readonly shadow = new THREE.Mesh(new THREE.CircleGeometry(.63, 14),
    new THREE.MeshBasicMaterial({ color: 0x172a37, transparent: true, opacity: .25, depthWrite: false }));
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
