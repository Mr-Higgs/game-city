import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import { contactShadowTexture, wheelRimTexture } from './textures.ts';

export const carTypes = {
  coupe: { label: 'Quay Flash', color: 0xd94b38, w: 1.82, d: 4.05, cabin: .51, mass: 820, force: 4200, max: 32, grip: 1.56 },
  wagon: { label: 'Saltline Wagon', color: 0x2f7d82, w: 1.9, d: 4.58, cabin: .73, mass: 1120, force: 4800, max: 28, grip: 2 },
  compact: { label: 'Kite Compact', color: 0xe6b144, w: 1.65, d: 3.28, cabin: .67, mass: 690, force: 3400, max: 26, grip: 1.92 },
};
export type CarType = keyof typeof carTypes;
export type DriveInput = { steer: number; throttle: number; handbrake: boolean; parking?: boolean };
export const parked: DriveInput = { steer: 0, throttle: 0, handbrake: true, parking: true };

const cube = new THREE.BoxGeometry();
const tire = new THREE.CylinderGeometry(.32, .32, .235, 20).rotateZ(Math.PI / 2);
const rim = new THREE.CylinderGeometry(.19, .19, .245, 16).rotateZ(Math.PI / 2);
const rimCap = new THREE.CircleGeometry(.185, 16);

const glass = new THREE.MeshPhysicalMaterial({
  color: 0x132028,
  metalness: 0.18,
  roughness: 0.06,
  clearcoat: 1.0,
  clearcoatRoughness: 0.04,
  envMapIntensity: 1.65,
});
const rubber = new THREE.MeshStandardMaterial({ color: 0x1b2126, roughness: 0.88, metalness: 0.04 });
const trimDark = new THREE.MeshStandardMaterial({ color: 0x1f252a, roughness: 0.55, metalness: 0.25 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xd9e0e5, roughness: 0.16, metalness: 0.92, envMapIntensity: 1.5 });
const alloy = new THREE.MeshStandardMaterial({
  color: 0xcbd2d6,
  map: wheelRimTexture() ?? null,
  roughness: 0.22,
  metalness: 0.85,
  envMapIntensity: 1.4,
});
const headlamp = new THREE.MeshStandardMaterial({
  color: 0xfff3d4,
  emissive: 0xffdf9a,
  emissiveIntensity: 0.95,
  roughness: 0.12,
  metalness: 0.1,
});
const taillamp = new THREE.MeshStandardMaterial({
  color: 0xb81f24,
  emissive: 0xe61e26,
  emissiveIntensity: 0.9,
  roughness: 0.18,
  metalness: 0.1,
});
const finishes = new Map<number, THREE.MeshPhysicalMaterial>();
const roofCenter = (cabin: number) => .33 + cabin * .68;
const roofHeight = .105;
const cabinDepth = (type: CarType) => type === 'wagon' ? .61 : .46;
const box = (parent: THREE.Group, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
  const mesh = new THREE.Mesh(cube, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

export function carModel(type: CarType, color = carTypes[type].color) {
  const { w, d, cabin } = carTypes[type];
  const group = new THREE.Group();
  let paint = finishes.get(color);
  if (!paint) {
    paint = new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.36,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
    });
    finishes.set(color, paint);
  }
  const cDepth = d * cabinDepth(type);
  const cY = .31 + cabin * .31;
  const cH = cabin * .73;
  // Lower chassis skirt & bumpers
  box(group, trimDark, 0, -.14, 0, w * .93, .19, d * .98);
  // Main lower body + sculpted hood & trunk deck
  box(group, paint, 0, .05, 0, w, .36, d * .99);
  box(group, paint, 0, .23, d * .29, w * .95, .17, d * .37);
  // Subtle hood power bulge
  box(group, paint, 0, .315, d * .28, w * .68, .05, d * .32);
  // Rear deck / trunk
  if (type !== 'wagon') {
    box(group, paint, 0, .235, -d * .38, w * .94, .16, d * .21);
  }
  // Greenhouse / cabin glass
  box(group, glass, 0, cY, -d * .09, w * .85, cH, cDepth * .9);
  // Sloped front windshield & rear glass for authentic silhouette
  const frontGlass = box(group, glass, 0, cY - .01, -d * .09 + cDepth * .46, w * .83, cH * 1.04, .06);
  frontGlass.rotation.x = -.36;
  const rearGlass = box(group, glass, 0, cY - .01, -d * .09 - cDepth * .46, w * .83, cH * 1.02, .06);
  rearGlass.rotation.x = type === 'wagon' ? .14 : .34;
  // Roof panel & B-pillars
  box(group, paint, 0, roofCenter(cabin), -d * .1, w * .82, roofHeight, d * (type === 'wagon' ? .58 : .38));
  box(group, paint, 0, .31 + cabin * .27, -d * .115, w * .875, cabin * .57, .095);
  // Front radiator grille, chrome surround & lower intake
  box(group, trimDark, 0, .14, d * .498, w * .52, .16, .04);
  box(group, chrome, 0, .14, d * .505, w * .54, .025, .025);
  box(group, trimDark, 0, -.03, d * .498, w * .72, .08, .05);
  // Chrome front/rear bumper lips & license plate
  box(group, chrome, 0, -.085, -d * .501, w * .84, .06, .06);
  box(group, chrome, 0, -.085, d * .501, w * .86, .06, .06);
  box(group, chrome, 0, .065, -d * .502, .34, .12, .022);
  // Dual exhaust tips
  for (const sign of [-1, 1]) {
    box(group, chrome, sign * w * .28, -.16, -d * .505, .08, .07, .09);
  }
  const wheels: THREE.Group[] = [];
  for (const sign of [-1, 1]) {
    // Headlights & wraparound taillights
    box(group, headlamp, sign * w * .34, .165, d * .496, w * .23, .11, .05);
    box(group, taillamp, sign * w * .33, .14, -d * .498, w * .26, .11, .05);
    // Side mirror with dark stalk
    box(group, trimDark, sign * w * .49, .36, d * .13, .12, .05, .06);
    box(group, paint, sign * w * .53, .38, d * .13, .14, .1, .16);
    // Side door trim line
    box(group, chrome, sign * (w * .502), .03, -.02, .016, .035, d * .64);
    for (const end of [1, -1]) {
      const wheel = new THREE.Group();
      wheel.position.set(sign * w * .47, -.25, end * d * .31);
      const tMesh = new THREE.Mesh(tire, rubber);
      tMesh.castShadow = true;
      const rMesh = new THREE.Mesh(rim, chrome);
      const cap = new THREE.Mesh(rimCap, alloy);
      cap.position.x = sign * .124;
      cap.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
      wheel.add(tMesh, rMesh, cap);
      wheels.push(wheel);
      group.add(wheel);
    }
  }
  const shadowTex = contactShadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.45).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x0b1216,
      map: shadowTex ?? null,
      transparent: true,
      opacity: shadowTex ? 0.65 : 0.26,
      depthWrite: false,
    }),
  );
  shadow.scale.set(w * 0.92, 1, d * 0.88);
  return { group, wheels, shadow };
}

export function addCarColliders(world: RAPIER.World, body: RAPIER.RigidBody, type: CarType) {
  const { w, d, cabin, mass } = carTypes[type];
  const bodyTop = .23;
  const roofTop = roofCenter(cabin) + roofHeight / 2;
  world.createCollider(RAPIER.ColliderDesc.cuboid(w * .48, bodyTop, d * .49).setMass(mass).setFriction(.3), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(w * .435, (roofTop - bodyTop) / 2, d * cabinDepth(type) / 2)
    .setTranslation(0, (bodyTop + roofTop) / 2, -d * .09).setDensity(0).setFriction(.3), body);
}

export class Vehicle {
  readonly type: CarType;
  readonly position = new THREE.Vector3();
  readonly body: RAPIER.RigidBody;
  readonly controller: RAPIER.DynamicRayCastVehicleController;
  readonly model: ReturnType<typeof carModel>;
  private readonly heading = new THREE.Vector3();
  get label() { return carTypes[this.type].label; }
  get speed() {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.z);
  }
  yaw = 0;
  private steering = 0;
  private readonly spawn: { x: number; z: number; yaw: number };

  constructor(type: CarType, world: RAPIER.World, scene: THREE.Scene, x: number, z: number, yaw: number) {
    this.type = type;
    this.spawn = { x, z, yaw };
    const { w, d } = carTypes[type];
    this.yaw = yaw;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, .61, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setGravityScale(.46)
      .setLinearDamping(.26)
      .setAngularDamping(2.4)
      .enabledRotations(false, true, false)
      .setCcdEnabled(true));
    addCarColliders(world, this.body, type);
    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;
    for (const side of [-1, 1]) for (const end of [1, -1]) {
      this.controller.addWheel({ x: side * w * .47, y: .04, z: end * d * .31 }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, .34, .32);
      const i = this.controller.numWheels() - 1;
      this.controller.setWheelSuspensionStiffness(i, 33);
      this.controller.setWheelSuspensionCompression(i, 4.6);
      this.controller.setWheelSuspensionRelaxation(i, 5.6);
      this.controller.setWheelMaxSuspensionTravel(i, .265);
      this.controller.setWheelMaxSuspensionForce(i, 8500);
    }
    this.model = carModel(type);
    scene.add(this.model.group, this.model.shadow);
    this.sync();
  }

  step(input: DriveInput, dt: number) {
    const { force, max, grip } = carTypes[this.type];
    const { x, z } = this.body.linvel();
    const q = this.body.rotation();
    const yaw = Math.atan2(2 * q.y * q.w, 1 - 2 * q.y * q.y);
    const speed = x * Math.sin(yaw) + z * Math.cos(yaw);
    const decel = (input.throttle < 0 && speed > 1.4) || (input.throttle > 0 && speed < -1.4);
    const reduced = speed * input.throttle > 0 ? 1 - Math.min(1, Math.abs(speed) / (input.throttle > 0 ? max : 8.5)) : 1;
    const thrust = decel ? 0 : input.throttle * force * reduced * (input.throttle < 0 ? .55 : 1);
    const rearBrake = input.parking || Math.hypot(x, z) < 2 ? 95 : 10;
    this.steering = THREE.MathUtils.damp(this.steering, -input.steer * (.56 / (1 + Math.abs(speed) * .038)), 9, dt);
    for (let i = 0; i < 4; i++) {
      const front = i % 2 === 0;
      this.controller.setWheelSteering(i, front ? this.steering : 0);
      this.controller.setWheelEngineForce(i, input.handbrake && !front ? 0 : thrust * (front ? .45 : .55));
      this.controller.setWheelBrake(i, decel ? 115 : input.handbrake && !front ? rearBrake : input.throttle ? 0 : 1.8);
      this.controller.setWheelFrictionSlip(i, input.handbrake && !front ? .44 : grip);
      this.controller.setWheelSideFrictionStiffness(i, input.handbrake && !front ? .24 : 1);
    }
    this.controller.updateVehicle(dt, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC, undefined, collider => collider.parent()?.handle !== this.body.handle);
  }

  sync() {
    const p = this.body.translation();
    const q = this.body.rotation();
    this.position.set(p.x, p.y, p.z);
    this.yaw = Math.atan2(2 * q.y * q.w, 1 - 2 * q.y * q.y);
    this.model.group.position.copy(this.position);
    this.model.group.quaternion.set(q.x, q.y, q.z, q.w);
    this.model.shadow.position.set(p.x, .103, p.z);
    for (let i = 0; i < 4; i++) {
      const wheel = this.model.wheels[i];
      wheel.position.y = .04 - (this.controller.wheelSuspensionLength(i) ?? .34);
      wheel.rotation.order = 'YXZ';
      wheel.rotation.y = this.controller.wheelSteering(i) ?? 0;
      wheel.rotation.x = this.controller.wheelRotation(i) ?? 0;
    }
  }

  exit(physics: Physics) {
    const { w, d } = carTypes[this.type];
    const side = w / 2 + .82;
    for (const sign of [-1, 1]) {
      const p = new THREE.Vector3(this.position.x + sign * side * Math.cos(this.yaw), .18,
        this.position.z - sign * side * Math.sin(this.yaw));
      if (physics.exitIsClear(p, this.body)) return p;
    }
    const forward = this.forward();
    for (const sign of [-1, 1]) {
      const p = new THREE.Vector3(this.position.x, .18, this.position.z).addScaledVector(forward, sign * (d / 2 + .82));
      if (physics.exitIsClear(p, this.body)) return p;
    }
    return null;
  }

  forward() {
    return this.heading.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  hasContact(world: RAPIER.World) {
    let contact = false;
    for (let i = 0; i < this.body.numColliders(); i++) world.contactPairsWith(this.body.collider(i), () => { contact = true; });
    return contact;
  }

  reset() {
    const { x, z, yaw } = this.spawn;
    this.body.setTranslation({ x, y: .61, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steering = 0;
    this.sync();
  }
}

export class ChaseCamera {
  private readonly smooth = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly rig: { height: number; distance: number; rise: number; lead: number };
  private ready = false;
  private heading = 0;
  private manualYaw = 0;
  private manualPitch = 0;
  private orbitYaw = 0;
  private orbitPitch = 0;

  constructor(rig = { height: .95, distance: 6.1, rise: 2.65, lead: 1.6 }) {
    this.rig = rig;
  }

  reset() {
    this.ready = false;
    this.manualYaw = this.manualPitch = this.orbitYaw = this.orbitPitch = 0;
  }
  look(dx: number, dy: number) {
    this.manualYaw = THREE.MathUtils.clamp(this.manualYaw - dx, -Math.PI, Math.PI);
    this.manualPitch = THREE.MathUtils.clamp(this.manualPitch + dy, -.24, .45);
  }

  update(camera: THREE.PerspectiveCamera, vehicle: Pick<Vehicle, 'position' | 'yaw' | 'speed' | 'body'>, physics: Physics, dt: number,
    look?: { turn: number; dragging: boolean; behind: boolean }) {
    this.target.copy(vehicle.position);
    this.target.y += this.rig.height;
    if (!this.ready) {
      this.ready = true;
      this.smooth.copy(this.target);
      this.heading = vehicle.yaw;
    }
    const weight = 1 - Math.exp(-7 * dt);
    this.smooth.lerp(this.target, weight);
    const yawDelta = vehicle.yaw - this.heading;
    this.heading += Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)) * weight;

    if (look?.turn) this.look(look.turn * dt * 1.9, 0);
    if (!look?.turn && !look?.dragging) this.manualYaw = this.manualPitch = 0;
    this.orbitYaw = THREE.MathUtils.damp(this.orbitYaw, look?.behind ? Math.PI : this.manualYaw, 8, dt);
    this.orbitPitch = THREE.MathUtils.damp(this.orbitPitch, this.manualPitch, 8, dt);
    const yaw = this.heading + this.orbitYaw;
    const speed = vehicle.speed;
    const back = this.rig.distance + speed * .045;
    const up = this.rig.rise + speed * .016;
    const pitch = Math.atan2(up, back) + this.orbitPitch;
    const radius = Math.hypot(back, up);
    const horizontal = Math.cos(pitch) * radius;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    this.direction.set(-sin * horizontal, Math.sin(pitch) * radius, -cos * horizontal);
    this.direction.add(this.smooth).sub(this.target);
    const length = this.direction.length();
    if (length > 0) this.direction.multiplyScalar(1 / length);
    const distance = physics.chaseCameraDistance(this.target, this.direction, length, vehicle.body);
    camera.position.copy(this.target).addScaledVector(this.direction, distance);
    const lead = this.rig.lead + speed * .045;
    this.target.x += sin * lead;
    this.target.z += cos * lead;
    camera.lookAt(this.target);
  }
}
