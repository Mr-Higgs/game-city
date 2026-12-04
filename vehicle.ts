import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import { carShell, carWheel, greenhouseSections } from './car-shell.ts';
import { contactShadowTexture } from './textures.ts';

export const carTypes = {
  coupe: { label: 'Quay Flash', color: 0xd94b38, w: 1.82, d: 4.05, cabin: .51, mass: 820, force: 4200, max: 32, grip: 1.56 },
  wagon: { label: 'Saltline Wagon', color: 0x2f7d82, w: 1.9, d: 4.58, cabin: .73, mass: 1120, force: 4800, max: 28, grip: 2 },
  compact: { label: 'Kite Compact', color: 0xe6b144, w: 1.65, d: 3.28, cabin: .67, mass: 690, force: 3400, max: 26, grip: 1.92 },
};
export type CarType = keyof typeof carTypes;
export type DriveInput = { steer: number; throttle: number; handbrake: boolean; parking?: boolean };
export const parked: DriveInput = { steer: 0, throttle: 0, handbrake: true, parking: true };

const roofCenter = (cabin: number) => .33 + cabin * .68;
const roofHeight = .105;

export function carModel(type: CarType, color = carTypes[type].color, patrol = false) {
  const { w, d, cabin } = carTypes[type];
  const group = new THREE.Group();
  group.add(...carShell(type, w, d, roofCenter(cabin) + roofHeight / 2, color, patrol));
  const wheels: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    for (const end of [1, -1]) {
      const wheel = carWheel(side);
      wheel.position.set(side * w * .435, -.25, end * d * .31);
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
  const sections = greenhouseSections(type, w / 2, d, roofTop);
  const floor = sections[0].flatMap(([x, , z]) => [x, bodyTop - .01, z]);
  const cabinHull = RAPIER.ColliderDesc.convexHull(new Float32Array([...floor, ...sections.flat(2)]))!;
  world.createCollider(cabinHull.setDensity(0).setFriction(.3), body);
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
      wheel.position.y = .04 - (this.controller.wheelSuspensionLength(i) || .34);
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
  private bank = 0;

  constructor(rig = { height: .95, distance: 6.1, rise: 2.65, lead: 1.6 }) {
    this.rig = rig;
  }

  reset() {
    this.ready = false;
    this.manualYaw = this.manualPitch = this.orbitYaw = this.orbitPitch = this.bank = 0;
  }
  look(dx: number, dy: number) {
    this.manualYaw = THREE.MathUtils.clamp(this.manualYaw - dx, -Math.PI, Math.PI);
    this.manualPitch = THREE.MathUtils.clamp(this.manualPitch + dy, -.24, .45);
  }

  update(camera: THREE.PerspectiveCamera, vehicle: Pick<Vehicle, 'position' | 'yaw' | 'speed' | 'body'>, physics: Physics, dt: number,
    look?: { turn: number; dragging: boolean; behind: boolean; bank?: number }) {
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
    this.bank = THREE.MathUtils.damp(this.bank, (look?.bank ?? 0) * .3, 5, dt);
    if (this.bank) camera.rotateZ(-this.bank);
  }
}
