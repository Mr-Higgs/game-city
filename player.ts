import * as THREE from 'three';
import { Avatar } from './avatar';
import { CAPSULE_BASE, Physics, STEP } from './physics';
import { contactShadowTexture } from './textures.ts';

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
