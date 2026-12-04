import type { Point } from './lanes';

export type Mission = {
  id: string;
  name: string;
  type: 'delivery' | 'getaway' | 'race';
  summary: string;
  seconds: number;
  start: Point;
  route: readonly Point[];
};

const dispatch = { x: 425, z: -119 };
export const missions: readonly Mission[] = [
  {
    id: 'sunwake-special', name: 'Sunwake Special', type: 'delivery', seconds: 42, start: dispatch,
    summary: 'Get a sealed radio part from the Tidewalk to the Daybreak service stop.',
    route: [{ x: 326, z: -122 }],
  },
  {
    id: 'night-signal', name: 'Night Signal', type: 'getaway', seconds: 65, start: dispatch,
    summary: 'Decoy the harbor patrol. Lose your two-star tail before the signal expires.',
    route: [],
  },
  {
    id: 'reef-run', name: 'Reef Run', type: 'race', seconds: 58, start: dispatch,
    summary: 'Drive through the four Glassreef timing gates in order.',
    route: [{ x: 390, z: -122 }, { x: 326, z: -122 }, { x: 326, z: -186 }, { x: 390, z: -186 }],
  },
];

type Phase = 'offer' | 'active' | 'passed' | 'failed';
export const distanceTo = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export class MissionBook {
  selected = missions[0];
  phase: Phase = 'offer';
  remaining = 0;
  private next = 0;
  failure = '';

  select(id: string) {
    if (this.phase === 'active') return false;
    const mission = missions.find(entry => entry.id === id);
    if (!mission) return false;
    this.selected = mission;
    this.phase = 'offer';
    return true;
  }

  startStatus(at: Point, driving: boolean) {
    if (this.phase !== 'offer' || distanceTo(at, this.selected.start) > 9) return 'unavailable';
    return this.selected.type === 'race' && !driving ? 'needs-car' : 'ready';
  }

  start(at: Point, driving = false) {
    if (this.startStatus(at, driving) !== 'ready') return false;
    this.phase = 'active';
    this.remaining = this.selected.seconds;
    this.next = 0;
    this.failure = '';
    return true;
  }

  get target(): Point | undefined {
    if (this.phase === 'offer') return this.selected.start;
    if (this.phase === 'active') return this.selected.route[this.next];
  }

  step(dt: number, at: Point, driving: boolean, heat: number, busted: boolean) {
    if (this.phase !== 'active') return;
    this.remaining = Math.max(0, this.remaining - dt);
    if (busted || this.remaining <= 0) {
      this.failure = busted ? 'Patrol caught you' : 'Time expired';
      this.phase = 'failed';
      return;
    }
    if (this.selected.type === 'getaway') {
      if (heat === 0) this.phase = 'passed';
      return;
    }
    const target = this.target;
    if (target && (this.selected.type !== 'race' || driving) && distanceTo(at, target) < 8) {
      if (++this.next === this.selected.route.length) this.phase = 'passed';
    }
  }

  get objective() {
    if (this.phase === 'offer') return 'Find the job marker on the Tidewalk.';
    if (this.phase === 'passed') return 'Job complete. Pick another on the jobs board.';
    if (this.phase === 'failed') return this.failure + '. Pick a job to try again.';
    if (this.selected.type === 'getaway') return 'Get out of the patrol’s sight and stay hidden until your wanted stars clear.';
    if (this.selected.type === 'race') return `Drive through gate ${this.next + 1} / ${this.selected.route.length}.`;
    return 'Deliver the radio part to the marked service stop.';
  }
}
