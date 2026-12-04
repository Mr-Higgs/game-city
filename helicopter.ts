import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CITY_EDGE, COAST } from './districts.ts';
import type { Physics } from './physics';
import { contactShadowTexture } from './textures.ts';

export type FlightInput = { yaw: number; pitch: number; collective: number };
type Pad = { x: number; z: number; yaw: number; color: number };

const skidHeight = .68;
const ceiling = 148;
const down = { x: 0, y: -1, z: 0 };
const box = new THREE.BoxGeometry();
const hull = new THREE.SphereGeometry(1, 24, 16);
const tube = new THREE.CylinderGeometry(.5, .5, 1, 14);
const metal = new THREE.MeshStandardMaterial({ color: 0x2a353c, roughness: 0.32, metalness: 0.78, envMapIntensity: 1.3 });
const trim = new THREE.MeshStandardMaterial({ color: 0xf1e1bf, roughness: 0.35, metalness: 0.25 });
const glass = new THREE.MeshPhysicalMaterial({
  color: 0x162933,
  roughness: 0.05,
  metalness: 0.18,
  clearcoat: 1.0,
  clearcoatRoughness: 0.04,
  envMapIntensity: 1.75,
});
const blades = new THREE.MeshStandardMaterial({ color: 0x1d2328, roughness: 0.42, metalness: 0.45 });
const port = new THREE.MeshStandardMaterial({ color: 0xff5a4c, emissive: 0xff3b2d, emissiveIntensity: 1.8, roughness: 0.2 });
const starboard = new THREE.MeshStandardMaterial({ color: 0x8dffcf, emissive: 0x35e8a0, emissiveIntensity: 1.8, roughness: 0.2 });
const disc = new THREE.CircleGeometry(4.15, 36);

function model(color: number) {
  const group = new THREE.Group();
  const frame = new THREE.Group();
  group.add(frame);
  const paint = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.2,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.4,
  });
  const part = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material,
    x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  part(frame, hull, paint, 0, .27, .16, 1.05, .71, 2.02);
  part(frame, hull, glass, 0, .5, .93, .94, .63, 1.35);
  part(frame, hull, paint, 0, .34, -.82, .98, .73, 1.31);
  part(frame, hull, metal, 0, .94, -.57, .59, .33, .85);
  part(frame, box, trim, 0, .27, .83, .07, .055, 1.76).rotation.x = -.26;
  for (const side of [-1, 1]) {
    part(frame, hull, glass, side * .88, .54, -.29, .105, .29, .57);
    part(frame, box, trim, side * .91, .14, -.33, .18, .12, 1.2);
    part(frame, box, metal, side * 1.04, -.6, .13, .12, .16, 3.5);
    part(frame, box, metal, side * 1.04, -.56, 1.94, .12, .16, .33).rotation.x = -.28;
    for (const z of [-.84, 1]) part(frame, tube, metal, side * .78, -.39, z, .15, .64, .15).rotation.z = side * .75;
    part(frame, hull, side < 0 ? port : starboard, side * .99, .78, -.42, .13, .1, .15);
  }
  part(frame, hull, paint, 0, .43, -3.05, .4, .31, 2.05).rotation.x = .11;
  part(frame, box, paint, 0, .72, -4.49, .2, .96, .59).rotation.x = -.27;
  part(frame, box, trim, 0, .46, -3.65, 1.62, .095, .49);
  part(frame, tube, metal, 0, 1.25, -.22, .14, .67, .14);

  const rotor = new THREE.Group();
  frame.add(rotor);
  rotor.position.set(0, 1.62, -.22);
  const blur = part(rotor, disc, new THREE.MeshBasicMaterial({
    color: 0x182932, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false,
  }), 0, -.015, 0, 1, 1, 1);
  blur.castShadow = false;
  blur.receiveShadow = false;
  blur.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Group();
    blade.rotation.y = i * Math.PI;
    rotor.add(blade);
    part(blade, box, blades, 2.08, 0, 0, 4.15, .05, .24);
    part(blade, box, trim, 3.95, .004, 0, .28, .052, .247);
  }
  const tailRotor = new THREE.Group();
  frame.add(tailRotor);
  tailRotor.position.set(.22, .73, -4.55);
  part(tailRotor, tube, metal, 0, 0, 0, .21, .28, .21).rotation.z = Math.PI / 2;
  part(tailRotor, box, blades, .13, 0, 0, .06, 1.58, .11);
  part(tailRotor, box, trim, .13, 0, 0, .06, .11, 1.55);
  return { group, frame, rotor, tailRotor, blur };
}

export class Helicopter {
  readonly label = 'Sunwake Scout';
  readonly position = new THREE.Vector3();
  readonly body: RAPIER.RigidBody;
  private readonly world: RAPIER.World;
  private readonly pad: Pad;
  private readonly model: ReturnType<typeof model>;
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
    this.model = model(pad.color);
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

  private ground(at: RAPIER.Vector, range: number) {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(at, down), range, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, this.body);
    return hit && hit.normal.y > .65 ? hit.timeOfImpact : null;
  }

  get landed() {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z) < 1.55 && this.ground(this.body.translation(), skidHeight + .13) !== null;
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
    if (input.yaw && flying) {
      this.yaw -= input.yaw * 1.45 * dt;
      this.setHeading();
    }
    this.pitch = THREE.MathUtils.damp(this.pitch, flying ? input.pitch * .21 : 0, 5, dt);
    this.roll = THREE.MathUtils.damp(this.roll, flying ? -input.yaw * .20 : 0, 5, dt);
    const forward = this.forward();
    const stride = flying ? input.pitch * (input.pitch > 0 ? 39 : 18) : 0;
    const lift = input.collective > 0 ? 13 : grounded ? 0 : 7.5;
    const aimY = input.collective > 0 ? Math.max(0, Math.min(lift, (ceiling - p.y) * 2)) : input.collective * lift;
    const velocity = (pos: number, speed: number, target: number, min: number, max: number) => {
      const bounded = THREE.MathUtils.clamp(target, Math.min(0, (min - pos) * 2), Math.max(0, (max - pos) * 2));
      return THREE.MathUtils.damp(speed, bounded, flying ? 2.55 : 7, dt);
    };
    this.body.setLinvel({
      x: velocity(p.x, v.x, forward.x * stride, 8 - CITY_EDGE, COAST - 5),
      y: THREE.MathUtils.damp(v.y, aimY, 5.2, dt),
      z: velocity(p.z, v.z, forward.z * stride, 8 - CITY_EDGE, CITY_EDGE - 8),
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
