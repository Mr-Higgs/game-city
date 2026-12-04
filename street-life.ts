import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { airportContains, airportCutsRoad, padOnTile } from './aviation-sites';
import { Avatar } from './avatar';
import { Crowd, CrowdWalker } from './crowd';
import { crowdLimit, nearCrowd, sidewalkTrack } from './crowd-profile';
import { CITY_EDGE, TILE } from './districts';
import { clearTurn, LaneDriver, LaneGraph, STOP_LINE, laneHeadway, lanePoint, sidewalkCrashDirection, sidewalkDirection, type Lane, type Point } from './lanes';
import { pedestrianContact } from './pedestrian-impact';
import { addCarColliders, carModel, carTypes, type CarType, type Vehicle } from './vehicle';

type Auto = { agent: LaneDriver; body: RAPIER.RigidBody; model: ReturnType<typeof carModel>; seed: number };
type Walker = {
  avatar: Avatar | null; visual: CrowdWalker; position: THREE.Vector3; axis: 'x' | 'z'; low: number; high: number;
  direction: number; pace: number; fleeing: number; down: number; fallYaw: number;
};
const knockdownTime = 3;
const models: CarType[] = ['compact', 'wagon', 'coupe'];
const carColors = [0xe6ad83, 0x688f93, 0xe5d9b2, 0x8c80a0, 0x8da994, 0x8197a8];
const separation = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export class StreetLife {
  readonly graph = new LaneGraph(CITY_EDGE, TILE, 390, airportCutsRoad);
  private readonly scene: THREE.Scene;
  private readonly world: RAPIER.World;
  private readonly autos: Auto[] = [];
  private readonly walkers: Walker[] = [];
  private readonly crowd: Crowd;
  private readonly walkerPose = new THREE.Group();
  pedestrianCap = 100;
  private readonly reserved = new Set<number>();
  private scan = 0;
  private next = 0;
  private readonly spawnPoint = { x: 0, z: 0 };
  private readonly turnSample = { x: 0, z: 0 };
  private trafficCap = 12;
  private crowdCap = 14;

  constructor(scene: THREE.Scene, world: RAPIER.World, renderer: THREE.WebGLRenderer | WebGPURenderer) {
    this.scene = scene;
    this.world = world;
    this.crowd = new Crowd(scene, renderer);
  }

  setDensity(traffic: number, crowd: number) {
    this.trafficCap = traffic;
    this.crowdCap = crowd;
  }

  eachAudibleCar(visit: (x: number, y: number, z: number, speed: number, yaw: number) => void) {
    for (const { agent, model } of this.autos) {
      visit(agent.position.x, model.group.position.y, agent.position.z, agent.speed, agent.yaw);
    }
  }

  private spawnCar(lane: Lane, progress: number) {
    const seed = this.next++;
    const type = models[seed % models.length];
    const agent = new LaneDriver(lane, progress, seed);
    const rotation = { x: 0, y: Math.sin(agent.yaw / 2), z: 0, w: Math.cos(agent.yaw / 2) };
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(agent.position.x, .57, agent.position.z)
      .setRotation(rotation));
    addCarColliders(this.world, body, type);
    const model = carModel(type, carColors[seed % carColors.length]);
    this.scene.add(model.group, model.shadow);
    this.autos.push({ agent, body, model, seed });
  }

  private removeCar(index: number) {
    const [{ agent, body, model }] = this.autos.splice(index, 1);
    if (agent.crossing) this.reserved.delete(agent.lane.to.id);
    this.world.removeRigidBody(body);
    this.scene.remove(model.group, model.shadow);
    model.shadow.geometry.dispose();
    model.shadow.material.dispose();
  }

  private spawnPedestrian(x: number, z: number, axis: 'x' | 'z', low: number, high: number) {
    const i = this.next++;
    const visual = new CrowdWalker(i);
    const avatar = this.crowd.ready ? null : new Avatar(0, 'pedestrian', i);
    const sidewalk = x > 420 ? .079 : .095;
    if (avatar) {
      avatar.group.scale.setScalar(visual.appearance.height);
      this.scene.add(avatar.group);
    }
    this.walkers.push({
      avatar, visual, position: new THREE.Vector3(x, sidewalk, z), axis, low, high,
      direction: i % 2 ? -1 : 1, pace: 1.12 + i % 4 * .16, fleeing: 0, down: 0, fallYaw: 0,
    });
  }

  private removePedestrian(index: number) {
    const [walker] = this.walkers.splice(index, 1);
    walker.avatar?.group.removeFromParent();
    walker.avatar?.dispose();
    walker.visual.dispose();
  }

  private populate(focus: Point, cars: readonly Vehicle[]) {
    for (let i = this.autos.length - 1; i >= 0; i--) {
      const distance = separation(this.autos[i].agent.position, focus);
      if (distance > 162 ** 2 || (this.autos.length > this.trafficCap && distance > 62 ** 2)) this.removeCar(i);
    }
    const cap = crowdLimit(this.pedestrianCap, this.crowdCap, this.crowd.ready);
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const distance = separation(this.walkers[i].position, focus);
      if (distance < 105 ** 2 && (this.walkers.length <= cap || distance < 40 ** 2)) continue;
      this.removePedestrian(i);
    }

    const fresh = !this.autos.length;
    const options: { lane: Lane; distance: number }[] = [];
    for (const lane of this.graph.lanes) {
      const distance = separation(lanePoint(lane, TILE / 2, this.spawnPoint), focus);
      if (distance > 116 ** 2 || distance < (fresh ? 10 : 54) ** 2) continue;
      options.push({ lane, distance });
    }
    if (fresh) options.sort((a, b) => a.distance - b.distance);
    const sequence = fresh ? options : options.slice(this.next % (options.length || 1)).concat(options.slice(0, this.next % (options.length || 1)));
    for (const { lane } of sequence) {
      if (this.autos.length >= this.trafficCap) break;
      const progress = STOP_LINE + 6 + (this.next * 7 % 30);
      const point = lanePoint(lane, progress, this.spawnPoint);
      if (separation(point, focus) < (fresh ? 12 : 48) ** 2) continue;
      if (this.autos.some(car => separation(car.agent.position, point) < 13 ** 2)) continue;
      if (cars.some(car => separation(car.position, point) < 6 ** 2)) continue;
      this.spawnCar(lane, progress);
    }

    const row = Math.floor(focus.z / TILE) * TILE;
    if (focus.x > 345) for (const offset of [-48, -26, -11, 3, 20, 41, 65]) {
      if (this.walkers.length >= Math.min(cap, 10)) break;
      const z = row + offset;
      if (Math.abs(z) > CITY_EDGE - 16 || this.walkers.some(w => separation(w.position, { x: 427.1, z }) < 10 ** 2)) continue;
      this.spawnPedestrian(427.1 + (this.next % 3 - 1) * .83, z, 'z', Math.max(-CITY_EDGE + 4, z - 17), Math.min(CITY_EDGE - 4, z + 17));
    }
    const col = Math.min(384, Math.floor(focus.x / TILE) * TILE);
    const spots: { x: number; z: number; axis: 'x' | 'z'; low: number; high: number }[] = [];
    for (let dx = -2 * TILE; dx <= 2 * TILE; dx += TILE) for (let dz = -2 * TILE; dz <= 2 * TILE; dz += TILE) {
      const x = col + dx, z = row + dz;
      if (x < -CITY_EDGE || x > 384 || z < -CITY_EDGE || z >= CITY_EDGE || padOnTile(x, z)) continue;
      const width = x === 384 ? 25 : 50;
      for (const offset of [22, 33, 44, 55]) for (const side of [0, 1]) {
        spots.push({ x: x + 13.67 + side * (width - 3.34), z: z + offset, axis: 'z', low: z + 17, high: z + 60 });
        if (offset < width + 8) spots.push({ x: x + offset, z: z + 13.67 + side * 48.66, axis: 'x',
          low: x + 17, high: x + width + 8 });
      }
    }
    spots.sort((a, b) => separation(a, focus) - separation(b, focus));
    for (const spot of spots) {
      if (this.walkers.length >= cap || separation(spot, focus) >= 102 ** 2) break;
      const { axis, low, high } = spot;
      if (airportContains(spot.x, spot.z) || this.walkers.some(w => separation(w.position, spot) < 6 ** 2)) continue;
      const across = axis === 'x' ? 'z' : 'x';
      const track = sidewalkTrack(spot[across], coordinate => this.walkers.some(w =>
        w.axis === axis && w.low < high && w.high > low && Math.abs(w.position[across] - coordinate) < .35));
      if (track === undefined) continue;
      spot[across] = track;
      this.spawnPedestrian(spot.x, spot.z, axis, low, high);
    }
  }

  reportCrash(impact: Point) {
    for (const walker of this.walkers) {
      if (walker.down > 0) continue;
      const flee = sidewalkCrashDirection(walker.position, walker.axis, walker.direction, impact);
      if (!flee) continue;
      walker.direction = flee;
      walker.fleeing = 1.4;
    }
  }

  hitPedestrians(car: Vehicle, onHit: (point: Point) => void) {
    const position = car.body.translation();
    const rotation = car.body.rotation();
    const yaw = Math.atan2(2 * rotation.y * rotation.w, 1 - 2 * rotation.y ** 2);
    const velocity = car.body.linvel();
    const speed = Math.hypot(velocity.x, velocity.z);
    const { w, d } = carTypes[car.type];
    for (const walker of this.walkers) {
      if (walker.down > 0 || !pedestrianContact(walker.position, position, yaw, w, d, speed)) continue;
      walker.down = knockdownTime;
      walker.fallYaw = Math.atan2(velocity.x, velocity.z);
      walker.direction = Math.sign(velocity[walker.axis]) || walker.direction;
      this.reportCrash(walker.position);
      onHit(walker.position);
    }
  }

  step(dt: number, focus: Point, cars: readonly Vehicle[], patrols: readonly { readonly position: Point; readonly speed: number }[],
    onFoot: boolean) {
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = .8;
      this.populate(focus, cars);
    }
    const actorObstacles = [...cars, ...patrols].map(car => car.position);
    const playerObstacles: Point[] = onFoot ? [...actorObstacles, focus] : actorObstacles;
    for (const auto of this.autos) {
      const { lane, position } = auto.agent;
      let headway = Infinity;
      for (const other of this.autos) {
        if (other === auto || other.agent.lane !== lane || other.agent.progress <= auto.agent.progress) continue;
        headway = Math.min(headway, other.agent.progress - auto.agent.progress);
      }
      for (const obstacle of actorObstacles) headway = Math.min(headway, laneHeadway(lane, position, obstacle, 1.8));
      if (onFoot) headway = Math.min(headway, laneHeadway(lane, position, focus, 1.5));
      auto.agent.step(dt, headway, this.reserved, auto.seed + lane.from.id * 11 + lane.to.id, (next, across) => {
        const exitTraffic = this.autos.filter(other => other !== auto && other.agent.lane === next).map(other => other.agent.position);
        return clearTurn(lane, next, across, [...playerObstacles, ...exitTraffic], this.turnSample);
      });
      auto.body.setNextKinematicTranslation({ x: position.x, y: .57, z: position.z });
      const angle = auto.agent.yaw / 2;
      auto.body.setNextKinematicRotation({ x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) });
    }
    const threats = [
      ...cars.map(({ position, speed }) => ({ x: position.x, z: position.z, speed })),
      ...patrols.map(({ position, speed }) => ({ x: position.x, z: position.z, speed })),
      ...this.autos.map(({ agent }) => ({ ...agent.position, speed: agent.speed })),
    ];
    for (const walker of this.walkers) {
      if (walker.down > 0) {
        walker.down = Math.max(0, walker.down - dt);
        if (!walker.down) walker.fleeing = 1.4;
        continue;
      }
      const { position, axis, low, high } = walker;
      const flee = sidewalkDirection(position, axis, walker.direction, threats);
      if (flee) {
        walker.fleeing = 1.4;
        walker.direction = flee;
      } else walker.fleeing = Math.max(0, walker.fleeing - dt);
      const pace = walker.fleeing > 0 ? 5.2 : walker.pace;
      const next = position[axis] + walker.direction * pace * dt;
      if (next < low || next > high) {
        if (flee === walker.direction) {
          position[axis] = THREE.MathUtils.clamp(next, low, high);
          continue;
        }
        walker.direction *= -1;
      }
      position[axis] = THREE.MathUtils.clamp(next, low, high);
    }
  }

  draw(dt: number, eye: THREE.Vector3) {
    for (const { model, agent } of this.autos) {
      const { x, z } = agent.position;
      model.group.position.set(x, .57, z);
      model.group.rotation.y = agent.yaw;
      model.shadow.position.set(x, .021, z);
      for (const wheel of model.wheels) wheel.rotation.x += agent.speed * dt * 3.1;
    }
    this.crowd.begin();
    const near = this.crowd.ready
      ? nearCrowd(this.walkers, w => w.position.distanceToSquared(eye), w => w.visual.tier)
      : undefined;
    for (const walker of this.walkers) {
      const { avatar, visual, position, axis, direction, pace, fleeing, low, high, down, fallYaw } = walker;
      const yaw = axis === 'x' ? -direction * Math.PI / 2 : direction > 0 ? Math.PI : 0;
      const speed = down > 0 || position[axis] === low || position[axis] === high ? 0 : fleeing > 0 ? 5.2 : pace;
      const lean = Math.PI / 2 * THREE.MathUtils.smoothstep(Math.min((knockdownTime - down) / .22, down / .38), 0, 1);
      const tilt = Math.sin(lean / 2);
      const pose = avatar?.group ?? this.walkerPose;
      avatar?.setDetailDistance(position.distanceToSquared(eye));
      avatar?.pose(position, yaw, speed, true, dt);
      pose.quaternion.set(Math.cos(fallYaw) * tilt, 0, -Math.sin(fallYaw) * tilt, Math.cos(lean / 2));
      pose.position.copy(position).y += .16 * Math.sin(lean);
      if (this.crowd.draw(visual, pose, eye, yaw, speed, dt, near?.has(walker) ?? false) && avatar) {
        avatar.group.removeFromParent();
        avatar.dispose();
        walker.avatar = null;
      }
    }
    this.crowd.end();
  }
}
