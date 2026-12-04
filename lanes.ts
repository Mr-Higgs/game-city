export type Point = { x: number; z: number };
export type Junction = Point & { id: number; exits: Lane[] };
export type Lane = { from: Junction; to: Junction; dx: number; dz: number; distance: number };
export const STOP_LINE = 8;
const LANE_OFFSET = 2.8;

export function lanePoint(lane: Lane, distance: number, point: Point) {
  point.x = lane.from.x + lane.dx * distance - lane.dz * LANE_OFFSET;
  point.z = lane.from.z + lane.dz * distance + lane.dx * LANE_OFFSET;
  return point;
}

export function laneHeadway(lane: Lane, position: Point, obstacle: Point, halfWidth: number) {
  const dx = obstacle.x - position.x;
  const dz = obstacle.z - position.z;
  const forward = dx * lane.dx + dz * lane.dz;
  const side = Math.abs(dx * lane.dz - dz * lane.dx);
  return forward > 0 && side < halfWidth ? forward : Infinity;
}

function crossingPoint(lane: Lane, next: Lane, a: number, point: Point) {
  const b = 1 - a;
  const { x, z } = lane.to;
  point.x = x + STOP_LINE * (-lane.dx * b * b + next.dx * a * a) - (lane.dz * b + next.dz * a) * LANE_OFFSET;
  point.z = z + STOP_LINE * (-lane.dz * b * b + next.dz * a * a) + (lane.dx * b + next.dx * a) * LANE_OFFSET;
  return point;
}

export function clearTurn(lane: Lane, next: Lane, across: number, obstacles: readonly Point[], sample: Point) {
  const blocked = () => obstacles.some(obstacle => Math.hypot(sample.x - obstacle.x, sample.z - obstacle.z) < 3.7);
  for (let i = 1; i <= 6; i++) {
    crossingPoint(lane, next, across + (1 - across) * i / 6, sample);
    if (blocked()) return false;
  }
  lanePoint(next, STOP_LINE + 5, sample);
  return !blocked();
}

export class LaneGraph {
  readonly lanes: Lane[] = [];
  readonly nodes: Junction[] = [];

  constructor(edge: number, tile: number, lastRoadX: number, closed?: (x: number, z: number, nextX: number, nextZ: number) => boolean) {
    const columns = Math.floor((lastRoadX + edge - 6) / tile) + 1;
    const rows = Math.floor(2 * edge / tile);
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const id = row * columns + col;
      this.nodes.push({ id, x: -edge + col * tile + 6, z: -edge + row * tile + 6, exits: [] });
    }
    for (const from of this.nodes) {
      const col = from.id % columns;
      const row = Math.floor(from.id / columns);
      for (const [dx, dz] of [[1, 0], [0, -1], [-1, 0], [0, 1]]) {
        if (col + dx < 0 || col + dx >= columns || row + dz < 0 || row + dz >= rows) continue;
        const to = this.nodes[from.id + dx + dz * columns];
        if (closed?.(from.x, from.z, to.x, to.z)) continue;
        const lane = { from, to, dx, dz, distance: tile };
        from.exits.push(lane);
        this.lanes.push(lane);
      }
    }
  }
}

export class LaneDriver {
  readonly position = { x: 0, z: 0 };
  readonly targetSpeed: number;
  speed = 0;
  yaw = 0;
  stopped = 0;
  crossing: Lane | null = null;
  private across = 0;
  lane: Lane;
  progress: number;

  constructor(lane: Lane, progress: number, seed: number) {
    this.lane = lane;
    this.progress = progress;
    this.targetSpeed = 8.8 + (seed % 6) * .68;
    this.yaw = Math.atan2(lane.dx, lane.dz);
    lanePoint(lane, progress, this.position);
  }

  step(dt: number, headway: number, reserved: Set<number>, turn: number, canTurn = (_next: Lane, _across: number) => true) {
    const lane = this.lane;
    if (this.crossing) {
      const next = this.crossing;
      if (!canTurn(next, this.across)) {
        this.speed = Math.max(0, this.speed - dt * 12);
        return;
      }
      const straight = lane.dx === next.dx && lane.dz === next.dz;
      const distance = straight ? STOP_LINE * 2 : 12.2;
      this.speed = Math.min(straight ? 8 : 6, this.speed + dt * 4.2);
      this.across = Math.min(1, this.across + this.speed * dt / distance);
      const a = this.across;
      const b = 1 - a;
      crossingPoint(lane, next, a, this.position);
      this.yaw = Math.atan2(lane.dx * b + next.dx * a, lane.dz * b + next.dz * a);
      if (a >= 1) {
        reserved.delete(lane.to.id);
        this.crossing = null;
        this.lane = next;
        this.progress = STOP_LINE;
        this.stopped = 0;
      }
      return;
    }
    const stop = lane.distance - STOP_LINE;
    const remaining = stop - this.progress;
    const clear = Math.max(0, Math.min(remaining, headway - 5.2));
    const cap = Math.min(this.targetSpeed, Math.sqrt(10 * clear));
    this.speed += Math.max(-9 * dt, Math.min(4.2 * dt, cap - this.speed));
    this.progress += Math.min(clear, this.speed * dt);
    lanePoint(lane, this.progress, this.position);
    if (remaining <= .045 && this.speed < .12 && headway > 6.4) {
      this.stopped += dt;
      if (this.stopped >= .52 && !reserved.has(lane.to.id)) {
        const exits = lane.to.exits.filter(next => next.to !== lane.from);
        const next = exits[turn % exits.length];
        if (next && canTurn(next, 0)) {
          this.crossing = next;
          this.across = 0;
          reserved.add(lane.to.id);
        }
      }
    }
  }
}

export function sidewalkDirection(point: Point, axis: 'x' | 'z', direction: number, threats: readonly (Point & { speed: number })[]) {
  let closest = 8.2 ** 2;
  let flee = 0;
  for (const threat of threats) {
    if (threat.speed < 5.5) continue;
    const distance = (point.x - threat.x) ** 2 + (point.z - threat.z) ** 2;
    if (distance >= closest) continue;
    closest = distance;
    flee = awayAlongSidewalk(point, axis, direction, threat);
  }
  return flee;
}

function awayAlongSidewalk(point: Point, axis: 'x' | 'z', direction: number, threat: Point) {
  return Math.sign(point[axis] - threat[axis]) || direction;
}

export function sidewalkCrashDirection(point: Point, axis: 'x' | 'z', direction: number, impact: Point) {
  return Math.hypot(point.x - impact.x, point.z - impact.z) < 12 ? awayAlongSidewalk(point, axis, direction, impact) : 0;
}
