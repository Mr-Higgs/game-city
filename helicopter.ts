import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CITY_EDGE, COAST } from './districts.ts';
import { helicopterModel } from './helicopter-model.ts';
import type { Physics } from './physics';
import { contactShadowTexture } from './textures.ts';

export type FlightInput = { bank: number; pitch: number; collective: number };
type Pad = { x: number; z: number; yaw: number; color: number };

const skidHeight = .68;
const ceiling = 148;
const maxBank = THREE.MathUtils.degToRad(33);
const maxPitch = THREE.MathUtils.degToRad(18);
const landingTilt = THREE.MathUtils.degToRad(8);
const down = { x: 0, y: -1, z: 0 };

export class Helicopter {
  readonly label = 'Sunwake Scout';
  readonly position = new THREE.Vector3();
  readonly body: RAPIER.RigidBody;
  private readonly world: RAPIER.World;
  private readonly pad: Pad;
  private readonly model: ReturnType<typeof helicopterModel>;
  private readonly shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4),
    new THREE.MeshBasicMaterial({
      color: 0x0c141a,
      map: contactShadowTexture() ?? null,
      transparent: true,
      opacity: .42,
      depthWrite: false,
    }));
  private readonly heading = new THREE.Vector3();
  private rotorSpeed = 0;
  private pitch = 0;
  private roll = 0;
  yaw: number;

  constructor(world: RAPIER.World, scene: THREE.Scene, pad: Pad) {
    this.world = world;
    this.pad = pad;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .enabledRotations(false, false, false).setCcdEnabled(true).setAngularDamping(4));
    const collider = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      world.createCollider(RAPIER.ColliderDesc.cuboid(w, h, d).setTranslation(x, y, z).setFriction(.7), this.body);
    };
    collider(.91, .64, 1.75, 0, .29, .16);
    collider(.23, .26, 1.5, 0, .43, -2.97);
    for (const x of [-1.04, 1.04]) collider(.06, .08, 1.75, x, -.6, .13);
    this.model = helicopterModel(pad.color);
    this.shadow.rotation.x = -Math.PI / 2;
    scene.add(this.model.group, this.shadow);
    this.yaw = pad.yaw;
    this.reset();
  }

  forward() {
    return this.heading.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  get speed() {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.z);
  }

  get altitude() { return Math.max(0, this.position.y - skidHeight); }
  get bank() { return this.roll; }
  get pitchAngle() { return this.pitch; }
  private get levelForLanding() { return Math.hypot(this.pitch, this.roll) <= landingTilt; }

  private ground(at: RAPIER.Vector, range: number) {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(at, down), range, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, this.body);
    return hit && hit.normal.y > .65 ? hit.timeOfImpact : null;
  }

  get landed() {
    const v = this.body.linvel();
    return this.levelForLanding && Math.hypot(v.x, v.y, v.z) < 1.55
      && this.ground(this.body.translation(), skidHeight + .13) !== null;
  }

  step(input: FlightInput | null, dt: number) {
    const v = this.body.linvel();
    if (!input) {
      if (this.body.gravityScale() !== 1) this.body.setGravityScale(1, true);
      this.pitch = THREE.MathUtils.damp(this.pitch, 0, 5, dt);
      this.roll = THREE.MathUtils.damp(this.roll, 0, 5, dt);
      return;
    }
    if (this.body.gravityScale() !== 0) this.body.setGravityScale(0, true);
    const p = this.body.translation();
    const grounded = this.ground(p, skidHeight + .12) !== null;
    const flying = !grounded || input.collective > 0;
    const onApproach = input.collective < 0 && this.ground(p, skidHeight + 1.3) !== null;
    const maneuvering = flying && !onApproach;
    const bankInput = maneuvering ? THREE.MathUtils.clamp(input.bank, -1, 1) : 0;
    const pitchInput = maneuvering ? THREE.MathUtils.clamp(input.pitch, -1, 1) : 0;
    const forward = this.forward();
    const forwardSpeed = Math.max(0, v.x * forward.x + v.z * forward.z);
    const cruise = THREE.MathUtils.smoothstep(forwardSpeed, 1.5, 25);
    this.pitch = THREE.MathUtils.damp(this.pitch, pitchInput * maxPitch, 5, dt);
    this.roll = THREE.MathUtils.damp(this.roll, bankInput * THREE.MathUtils.lerp(.14, maxBank, cruise), 5, dt);
    const turn = bankInput * .95 + (maneuvering ? this.roll / maxBank * cruise * 1.55 : 0);
    if (turn) {
      this.yaw -= turn * dt;
      this.setHeading();
      this.forward();
    }
    const stride = pitchInput * (pitchInput > 0 ? 39 : 18);
    const slip = maneuvering ? Math.sin(this.roll) * cruise * 8 : 0;
    const lift = input.collective > 0 ? 13 : grounded ? 0 : 7.5;
    const aimY = input.collective > 0 ? Math.max(0, Math.min(lift, (ceiling - p.y) * 2))
      : onApproach && !this.levelForLanding ? 0 : input.collective * lift;
    const velocity = (pos: number, speed: number, target: number, min: number, max: number) => {
      const bounded = THREE.MathUtils.clamp(target, Math.min(0, (min - pos) * 2), Math.max(0, (max - pos) * 2));
      return THREE.MathUtils.damp(speed, bounded, flying ? 2.55 : 7, dt);
    };
    this.body.setLinvel({
      x: velocity(p.x, v.x, forward.x * stride - forward.z * slip, 8 - CITY_EDGE, COAST - 5),
      y: THREE.MathUtils.damp(v.y, aimY, 5.2, dt),
      z: velocity(p.z, v.z, forward.z * stride + forward.x * slip, 8 - CITY_EDGE, CITY_EDGE - 8),
    }, true);
  }

  sync(dt: number, piloted: boolean) {
    const { x, y, z } = this.body.translation();
    this.position.set(x, y, z);
    this.model.group.position.copy(this.position);
    this.model.group.rotation.y = this.yaw;
    this.model.frame.rotation.set(this.pitch, 0, this.roll);
    this.rotorSpeed = THREE.MathUtils.damp(this.rotorSpeed, piloted ? 37 : 0, piloted ? 2 : 1.5, dt);
    this.model.rotor.rotation.y += this.rotorSpeed * dt;
    this.model.tailRotor.rotation.x -= this.rotorSpeed * dt * 2.9;
    this.model.blur.material.opacity = this.rotorSpeed * .0046;
    const distance = piloted ? this.ground(this.position, 45) : null;
    const height = distance ?? y;
    this.shadow.visible = height < 40;
    this.shadow.position.set(x, Math.max(.11, y - height + .035), z);
    this.shadow.scale.set(1.22 + height * .035, 2.25 + height * .035, 1);
    this.shadow.material.opacity = .25 * Math.max(0, 1 - height / 40);
  }

  exit(physics: Physics) {
    if (!this.landed) return null;
    const p = this.body.translation();
    for (const side of [-1, 1]) {
      const at = new THREE.Vector3(p.x + side * 1.95 * Math.cos(this.yaw), p.y, p.z - side * 1.95 * Math.sin(this.yaw));
      const floor = this.ground(at, skidHeight + .45);
      if (floor === null || floor < skidHeight - .25) continue;
      at.y -= floor - .045;
      if (physics.exitIsClear(at, this.body)) return at;
    }
    return null;
  }

  private setHeading() {
    this.body.setRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) }, true);
  }

  reset() {
    this.yaw = this.pad.yaw;
    this.body.setTranslation({ x: this.pad.x, y: skidHeight + .13, z: this.pad.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setGravityScale(1, true);
    this.pitch = this.roll = this.rotorSpeed = 0;
    this.setHeading();
    this.sync(0, false);
  }
}
