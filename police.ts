import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Avatar } from './avatar';
import { patrolPursuitSpeed } from './heat';
import type { LaneGraph, Point } from './lanes';
import { addCarColliders, carModel, type Vehicle } from './vehicle';
import { roundGeometry, VehicleParts } from './vehicle-geometry.ts';

type Patrol = {
  body: RAPIER.RigidBody; model: ReturnType<typeof carModel>; lenses: THREE.Mesh[]; position: THREE.Vector3;
  heading: number; speed: number; officer: Avatar; dismount: number;
};
const blue = new THREE.MeshStandardMaterial({ color: 0x5ac5ff, emissive: 0x138dff, emissiveIntensity: 2.6, roughness: 0.15, metalness: 0.1 });
const red = new THREE.MeshStandardMaterial({ color: 0xff554f, emissive: 0xff1822, emissiveIntensity: 2.4, roughness: 0.15, metalness: 0.1 });
const blueOff = new THREE.MeshStandardMaterial({ color: 0x224a68, roughness: .24 });
const redOff = new THREE.MeshStandardMaterial({ color: 0x682a36, roughness: .24 });
const housing = new THREE.MeshStandardMaterial({ color: 0x202b32, metalness: .35, roughness: .4 });
const barParts = new VehicleParts();
barParts.rounded(housing, [0, .955, -.25], [1.14, .098, .265]);
for (const side of [-1, 1]) barParts.box(housing, [side * .36, .92, -.25], [.17, .085, .2]);
const barTemplate = barParts.meshes(false);

function lightbar() {
  const lenses = [red, blue].map((finish, i) => {
    const lens = new THREE.Mesh(roundGeometry, finish);
    lens.scale.set(.5, .072, .232);
    lens.position.set((i ? 1 : -1) * .278, 1.009, -.25);
    return lens;
  });
  return { base: barTemplate.map(mesh => mesh.clone()), lenses };
}
const sightRange = 46;

export class Police {
  private readonly patrols: Patrol[] = [];
  private readonly target = new THREE.Vector3();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private readonly officerPosition = new THREE.Vector3();
  private elapsed = 0;
  private cooldown = 0;
  private lastKnown: Point | null = null;
  private readonly world: RAPIER.World;
  private readonly scene: THREE.Scene;
  private readonly graph: LaneGraph;

  constructor(scene: THREE.Scene, world: RAPIER.World, graph: LaneGraph) {
    this.scene = scene;
    this.world = world;
    this.graph = graph;
  }

  get positions(): readonly Point[] { return this.patrols.map(patrol => patrol.position); }
  get traffic(): readonly { readonly position: Point; readonly speed: number }[] { return this.patrols; }

  private clear(from: Point, to: Point, height: number, limit: number, exclude?: RAPIER.RigidBody) {
    this.rayOrigin.set(from.x, height, from.z);
    this.rayDirection.set(to.x - from.x, 0, to.z - from.z);
    const length = this.rayDirection.length();
    if (length > limit) return false;
    if (length <= 2.5) return true;
    this.rayDirection.multiplyScalar(1 / length);
    return !this.world.castRay(new RAPIER.Ray(this.rayOrigin, this.rayDirection), length - 1.1, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, exclude);
  }

  private spawn(focus: Point) {
    const choices = this.graph.nodes.filter(node => {
      const d = Math.hypot(node.x - focus.x, node.z - focus.z);
      return d >= 39 && d < 104 && this.patrols.every(p => Math.hypot(node.x - p.position.x, node.z - p.position.z) > 31);
    });
    choices.sort((a, b) => {
      const score = (p: Point) => Math.hypot(p.x - focus.x, p.z - focus.z) + (Math.min(Math.abs(p.x - focus.x), Math.abs(p.z - focus.z)) * 1.25);
      return score(a) - score(b);
    });
    const at = choices[0];
    if (!at) return;
    const heading = Math.atan2(focus.x - at.x, focus.z - at.z);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, .57, at.z));
    addCarColliders(this.world, body, 'wagon');
    const model = carModel('wagon', 0xe3edf1, true);
    const { base, lenses } = lightbar();
    model.group.add(...base, ...lenses);
    const officer = new Avatar(heading + Math.PI, 'officer', at.id);
    officer.group.visible = false;
    this.scene.add(model.group, model.shadow, officer.group);
    this.patrols.push({ body, model, lenses, position: new THREE.Vector3(at.x, .57, at.z), heading, speed: 0, officer, dismount: 0 });
  }

  private remove() {
    const patrol = this.patrols.pop()!;
    this.world.removeRigidBody(patrol.body);
    this.scene.remove(patrol.model.group, patrol.model.shadow, patrol.officer.group);
    patrol.officer.dispose();
    patrol.model.shadow.geometry.dispose();
    patrol.model.shadow.material.dispose();
  }

  step(dt: number, focus: Point, stars: number, car: Vehicle | null) {
    const count = Math.min(stars, 5);
    const limitedSight = car !== null && stars > 0 && stars < 4;
    if (!limitedSight) this.lastKnown = null;
    else if (!this.lastKnown || this.patrols.some(patrol => this.clear(patrol.position, focus, 1.24, sightRange))) {
      this.lastKnown = { x: focus.x, z: focus.z };
    }
    const searchAt = this.lastKnown ?? focus;
    this.elapsed += dt;
    this.cooldown -= dt;
    if (this.patrols.length > count) this.remove();
    if (this.patrols.length < count && this.cooldown <= 0) {
      this.cooldown = 2.5;
      this.spawn(searchAt);
    }
    const pursuitSpeed = patrolPursuitSpeed(stars, car !== null);
    for (const patrol of this.patrols) {
      const { position } = patrol;
      if (this.clear(position, searchAt, 1.1, 100, car?.body)) this.target.set(searchAt.x, .57, searchAt.z);
      else {
        let best = Infinity;
        this.target.copy(position);
        for (const node of this.graph.nodes) {
          const here = Math.hypot(node.x - position.x, node.z - position.z);
          if (here < 4 || here > 73) continue;
          const score = Math.hypot(node.x - searchAt.x, node.z - searchAt.z) + here * .19;
          if (score >= best || !this.clear(position, node, 1.1, 73)) continue;
          best = score;
          this.target.set(node.x, .57, node.z);
        }
      }
      const dx = this.target.x - position.x;
      const dz = this.target.z - position.z;
      const desired = Math.atan2(dx, dz);
      const error = Math.atan2(Math.sin(desired - patrol.heading), Math.cos(desired - patrol.heading));
      patrol.heading += THREE.MathUtils.clamp(error, -dt * 2.9, dt * 2.9);
      const distance = Math.hypot(position.x - searchAt.x, position.z - searchAt.z);
      const limit = Math.hypot(dx, dz) < 1 || distance < 6.4 ? 0 : distance < 14 ? Math.min(9, pursuitSpeed) : pursuitSpeed;
      patrol.speed = THREE.MathUtils.damp(patrol.speed, limit * Math.max(.12, Math.cos(error)), 3.2, dt);
      position.x += Math.sin(patrol.heading) * patrol.speed * dt;
      position.z += Math.cos(patrol.heading) * patrol.speed * dt;
      patrol.body.setNextKinematicTranslation(position);
      patrol.body.setNextKinematicRotation({ x: 0, y: Math.sin(patrol.heading / 2), z: 0, w: Math.cos(patrol.heading / 2) });
    }
  }

  detection(focus: Point) {
    let seen = false;
    let close = false;
    for (const patrol of this.patrols) {
      if (!this.clear(patrol.position, focus, 1.24, sightRange)) continue;
      seen = true;
      if (Math.hypot(patrol.position.x - focus.x, patrol.position.z - focus.z) < 9.5) close = true;
    }
    return { seen, close };
  }

  draw(dt: number, eye: THREE.Vector3, focus: Point) {
    for (const patrol of this.patrols) {
      const { model, lenses, position, heading, speed, officer, body } = patrol;
      model.group.position.copy(position);
      model.group.rotation.y = heading;
      model.shadow.position.set(position.x, .024, position.z);
      const pulse = Math.floor(this.elapsed * 16) % 8;
      lenses[0].material = pulse === 0 || pulse === 2 ? red : redOff;
      lenses[1].material = pulse === 4 || pulse === 6 ? blue : blueOff;
      for (const wheel of model.wheels) wheel.rotation.x += speed * dt * 3.1;
      const dx = focus.x - position.x, dz = focus.z - position.z;
      const stoppedNearby = speed < (patrol.dismount > 0 ? 1.25 : .55) && dx * dx + dz * dz < 12 ** 2;
      patrol.dismount = THREE.MathUtils.clamp(patrol.dismount + dt * (stoppedNearby ? 2.3 : -3.6), 0, 1);
      const progress = patrol.dismount;
      officer.group.visible = progress > 0;
      if (progress === 0) continue;
      const side = -(.89 + progress * .57);
      this.officerPosition.set(
        position.x + Math.cos(heading) * side + Math.sin(heading) * .4,
        .06,
        position.z - Math.sin(heading) * side + Math.cos(heading) * .4,
      );
      const ground = this.world.castRay(new RAPIER.Ray({ ...this.officerPosition, y: .38 }, { x: 0, y: -1, z: 0 }), .54,
        true, RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, body);
      if (ground && ground.timeOfImpact > .02) this.officerPosition.y = .38 - ground.timeOfImpact;
      officer.setDetailDistance(this.officerPosition.distanceToSquared(eye));
      const leaving = heading + Math.PI / 2, returning = heading - Math.PI / 2;
      const facing = progress > .86
        ? Math.atan2(this.officerPosition.x - focus.x, this.officerPosition.z - focus.z)
        : stoppedNearby ? leaving : returning;
      officer.pose(this.officerPosition, facing, progress < 1 ? 1.6 : 0, true, dt);
    }
  }

  reset() {
    while (this.patrols.length) this.remove();
    this.cooldown = 0;
    this.lastKnown = null;
  }
}
