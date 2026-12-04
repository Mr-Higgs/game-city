import RAPIER from '@dimforge/rapier3d-compat';
import type { SolidBox } from './city';

export const STEP = 1 / 60;
const HALF_HEIGHT = .48;
const RADIUS = .33;
export const CAPSULE_BASE = HALF_HEIGHT + RADIUS;
type ShoreOpening = { z: number; halfWidth: number };

export class Physics {
  readonly world = new RAPIER.World({ x: 0, y: -23, z: 0 });
  private readonly controller = this.world.createCharacterController(.025);
  private readonly streamed = new Map<string, RAPIER.Collider[]>();
  private readonly body: RAPIER.RigidBody;
  private readonly capsule: RAPIER.Collider;
  private readonly onFootGroups: number;
  private readonly intent = { x: 0, y: 0, z: 0 };
  private readonly cameraVolume = new RAPIER.Ball(.28);
  private pendingJump = 0;
  private verticalSpeed = 0;
  grounded = false;

  static async create(x: number, z: number, west: number, east: number, limit: number, opening?: ShoreOpening) {
    await RAPIER.init();
    return new Physics(x, z, west, east, limit, opening);
  }

  private constructor(x: number, z: number, west: number, east: number, limit: number, opening?: ShoreOpening) {
    this.world.timestep = STEP;
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(x, CAPSULE_BASE + .17, z));
    this.capsule = this.world.createCollider(RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS), this.body);
    this.onFootGroups = this.capsule.collisionGroups();
    this.controller.enableAutostep(.24, .24, false);
    this.controller.enableSnapToGround(.24);
    const width = east - west;
    const center = (west + east) / 2;
    this.box({ x: center, y: -.5, z: 0, w: width + 4, h: 1, d: 2 * limit + 4 });
    this.box({ x: west - 1, y: 4, z: 0, w: 2, h: 10, d: 2 * limit + 4 });
    const eastWall = (from: number, to: number) =>
      this.box({ x: east + 1, y: 4, z: (from + to) / 2, w: 2, h: 10, d: to - from });
    if (opening) {
      eastWall(-limit - 2, opening.z - opening.halfWidth);
      eastWall(opening.z + opening.halfWidth, limit + 2);
    } else eastWall(-limit - 2, limit + 2);
    this.box({ x: center, y: 4, z: -limit - 1, w: width + 4, h: 10, d: 2 });
    this.box({ x: center, y: 4, z: limit + 1, w: width + 4, h: 10, d: 2 });
  }

  private box(box: SolidBox) {
    const { x, y, z, w, h, d } = box;
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
  }

  syncChunks(chunks: ReadonlyMap<string, { solids: readonly SolidBox[] }>) {
    for (const [key, colliders] of this.streamed) {
      if (chunks.has(key)) continue;
      for (const collider of colliders) this.world.removeCollider(collider, false);
      this.streamed.delete(key);
    }
    for (const [key, chunk] of chunks) {
      if (!this.streamed.has(key)) this.streamed.set(key, chunk.solids.map(box => this.box(box)));
    }
  }

  translation() {
    return this.body.translation();
  }

  queueJump() {
    this.pendingJump = .14;
  }

  setOnFoot(position: RAPIER.Vector | null) {
    this.body.setEnabled(position !== null);
    this.capsule.setCollisionGroups(position ? this.onFootGroups : 0);
    this.pendingJump = 0;
    this.verticalSpeed = 0;
    this.grounded = false;
    if (position) this.body.setTranslation({ x: position.x, y: position.y + CAPSULE_BASE, z: position.z }, true);
  }

  exitIsClear(position: RAPIER.Vector, vehicle: RAPIER.RigidBody) {
    return !this.world.intersectionWithShape(
      { x: position.x, y: position.y + CAPSULE_BASE, z: position.z }, { x: 0, y: 0, z: 0, w: 1 },
      this.capsule.shape, undefined, undefined, this.capsule, vehicle,
    );
  }

  step(vx: number, vz: number, beforeStep?: () => void) {
    beforeStep?.();
    if (!this.body.isEnabled()) {
      this.world.step();
      return 0;
    }
    this.pendingJump = Math.max(0, this.pendingJump - STEP);
    if (this.grounded && this.pendingJump > 0) {
      this.verticalSpeed = 7.7;
      this.pendingJump = 0;
    } else {
      this.verticalSpeed = Math.max(-22, this.verticalSpeed - 23 * STEP);
    }
    const feet = this.body.translation();
    const { intent } = this;
    intent.x = vx * STEP;
    intent.y = this.verticalSpeed * STEP;
    intent.z = vz * STEP;
    this.controller.computeColliderMovement(this.capsule, intent);
    const move = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if ((this.grounded && this.verticalSpeed < 0) || (this.verticalSpeed > 0 && move.y < intent.y - .001)) {
      this.verticalSpeed = 0;
    }
    this.body.setNextKinematicTranslation({ x: feet.x + move.x, y: feet.y + move.y, z: feet.z + move.z });
    this.world.step();
    return Math.hypot(move.x, move.z) / STEP;
  }

  cameraDistance(origin: RAPIER.Vector, direction: RAPIER.Vector, limit: number) {
    const hit = this.world.castRay(new RAPIER.Ray(origin, direction), limit, true, undefined, undefined, this.capsule);
    return hit ? Math.max(.32, hit.timeOfImpact - .22) : limit;
  }

  chaseCameraDistance(origin: RAPIER.Vector, direction: RAPIER.Vector, limit: number, vehicle: RAPIER.RigidBody) {
    const hit = this.world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, direction, this.cameraVolume,
      .02, limit, false, undefined, undefined, this.capsule, vehicle);
    return hit?.time_of_impact ?? limit;
  }
}
