import * as THREE from 'three';
import { joints, pedestrianStyles, personMesh, type PersonRole } from './person-mesh.ts';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const upperLeg = joints[7][1] - joints[8][1];
const lowerLeg = joints[8][1] - joints[9][1];
const cycleLength = Math.PI * 2;
const footRest = upperLeg + lowerLeg;
const sides = [[3, 4, 7, 8, 9], [5, 6, 10, 11, 12]];

function stepOffset(phase: number, stance: number, reach: number) {
  return phase < stance ? lerp(reach, -reach, phase / stance)
    : lerp(-reach, reach, smoothstep(phase, stance, 1));
}

export class Avatar {
  readonly group = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly bones: THREE.Bone[];
  private readonly skeleton: THREE.Skeleton;
  private readonly near: THREE.SkinnedMesh;
  private readonly far: THREE.SkinnedMesh | null;
  private elapsed: number;
  private cycle: number;
  private speed = 0;
  private airborne = 0;
  private yaw: number;

  constructor(yaw: number, role: PersonRole = 'player', seed = 0) {
    this.yaw = yaw;
    this.cycle = (seed * .381966) % 1;
    this.elapsed = seed * .51;
    this.group.add(this.rig);
    this.bones = joints.map(() => new THREE.Bone());
    for (let i = 0; i < joints.length; i++) {
      const [x, y, z, parent] = joints[i];
      const [px, py, pz] = parent === -1 ? [0, 0, 0] : joints[parent];
      const bone = this.bones[i];
      bone.position.set(x - px, y - py, z - pz);
      (parent === -1 ? this.rig : this.bones[parent]).add(bone);
    }
    this.group.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
    const style = seed % pedestrianStyles;
    this.near = personMesh(role, style, true);
    this.far = role === 'player' ? null : personMesh(role, style, false);
    for (const mesh of this.far ? [this.near, this.far] : [this.near]) {
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.rig.add(mesh);
    }
    this.rig.rotation.y = yaw;
    if (this.far) this.setDetailDistance(Infinity);
  }

  setDetailDistance(distanceSquared: number) {
    if (!this.far) return;
    const detail = distanceSquared < (this.near.visible ? 24 : 21) ** 2;
    this.near.visible = detail;
    this.far.visible = !detail;
  }

  dispose() {
    this.skeleton.dispose();
  }

  pose(position: THREE.Vector3, targetYaw: number, moving: number, grounded: boolean, dt: number) {
    const turn = Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw));
    this.yaw += turn * (1 - Math.exp(-16 * dt));
    this.group.position.copy(position);
    this.rig.rotation.y = this.yaw;
    this.elapsed += dt;
    this.speed = damp(this.speed, moving, 13, dt);
    this.airborne = damp(this.airborne, grounded ? 0 : 1, 16, dt);
    const motion = smoothstep(this.speed, .04, 1.15);
    const run = smoothstep(this.speed, 2.2, 6.4);
    const frequency = lerp(.92 + this.speed * .14, 1.62 + this.speed * .105, run);
    this.cycle = (this.cycle + dt * frequency * motion) % 1;
    const swing = Math.cos(this.cycle * cycleLength);
    const stance = lerp(.62, .46, run);
    const reach = Math.min(.49, this.speed * stance / (2 * frequency));
    const recovery = motion * (1 - this.airborne);
    const opposite = (this.cycle + .5) % 1;
    const planted = Math.max(this.cycle < stance ? Math.abs(stepOffset(this.cycle, stance, reach)) : 0,
      opposite < stance ? Math.abs(stepOffset(opposite, stance, reach)) : 0) * recovery;
    const height = Math.min(footRest - .006 - .032 * run, Math.sqrt((footRest - .001) ** 2 - planted ** 2));
    const flight = stance < .5 && this.cycle % .5 > stance
      ? Math.sin(Math.PI * (this.cycle % .5 - stance) / (.5 - stance)) * .052 * recovery : 0;
    const rise = (height - footRest) * recovery + flight;
    const breathe = Math.sin(this.elapsed * 2.3) * (1 - motion) * (1 - this.airborne);
    const pelvis = this.bones[0], chest = this.bones[1], head = this.bones[2];
    pelvis.position.set(swing * .023 * recovery, .91 + rise, 0);
    pelvis.rotation.y = swing * .14 * recovery;
    chest.rotation.set(-lerp(.016 + .2 * run, .19, this.airborne) + breathe * .008,
      -swing * .23 * recovery + clamp(turn, -.5, .5) * .16, swing * .05 * recovery);
    head.rotation.set(.087 * run, Math.sin(this.elapsed * .7) * (1 - motion) * .12, -chest.rotation.z * .55);
    for (let i = 0; i < sides.length; i++) {
      const [upper, lower, thigh, shin, foot] = sides[i];
      const side = i ? 1 : -1;
      const phase = (this.cycle + i * .5) % 1;
      const swingProgress = clamp((phase - stance) / (1 - stance), 0, 1);
      const forward = stepOffset(phase, stance, reach);
      const lift = Math.sin(swingProgress * Math.PI) ** 1.3 * lerp(.115, .285, run) * recovery;
      const targetX = lerp(forward * recovery + side * .023 * (1 - motion), i ? -.18 : .24, this.airborne);
      const targetY = lerp(footRest + rise - lift, i ? .60 : .55, this.airborne);
      const distance = Math.min(Math.hypot(targetX, targetY), footRest - .0003);
      const hip = Math.atan2(targetX, targetY) + Math.acos(clamp(
        (upperLeg ** 2 + distance ** 2 - lowerLeg ** 2) / (2 * upperLeg * distance), -1, 1));
      const knee = -Math.acos(clamp((distance ** 2 - upperLeg ** 2 - lowerLeg ** 2) / (2 * upperLeg * lowerLeg), -1, 1));
      const toe = Math.sin(swingProgress * Math.PI * 2) * recovery * .32;
      this.bones[thigh].rotation.set(hip, 0, side * .028);
      this.bones[shin].rotation.x = knee;
      this.bones[foot].rotation.x = -hip - knee + toe + .31 * this.airborne;
      this.bones[upper].rotation.set(lerp(side * swing * recovery * lerp(.37, .67, run) - .074, -.39 + side * .23, this.airborne),
        0, side * (.13 + run * .06 + this.airborne * .18 + breathe * .018));
      this.bones[lower].rotation.x = lerp(.13 + run * .78 + (1 - side * swing) * .13 * recovery, .74, this.airborne);
    }
  }
}
