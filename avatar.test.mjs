import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Avatar } from './avatar.ts';

function meshes(avatar) {
  const result = [];
  avatar.group.traverse(node => { if (node.isSkinnedMesh) result.push(node); });
  return result;
}

test('pedestrians share geometry and switch one mesh at a time with LOD hysteresis', () => {
  const first = new Avatar(0, 'pedestrian', 2);
  const second = new Avatar(1, 'pedestrian', 8);
  const [near, far] = meshes(first);
  assert.equal(near.geometry, meshes(second)[0].geometry);
  assert.notEqual(near.skeleton, meshes(second)[0].skeleton);
  assert.equal(near.skeleton, far.skeleton);
  assert.ok(near.geometry.index.count > far.geometry.index.count * 2);
  assert.equal(far.castShadow, false);
  for (const [distance, detailed] of [[18, true], [23, true], [25, false], [23, false], [20, true]]) {
    first.setDetailDistance(distance ** 2);
    assert.equal(near.visible, detailed);
    assert.equal(far.visible, !detailed);
  }
  assert.equal(meshes(new Avatar(0)).length, 1);
});

test('the walking and airborne poses bend the knees independently without changing the world-root tilt', () => {
  const avatar = new Avatar(0, 'pedestrian', 1);
  const position = new Vector3(8, .13, -13);
  const externalTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  avatar.group.quaternion.copy(externalTilt);
  const { bones } = meshes(avatar)[0].skeleton;
  let kneeDifference = 0;
  for (let i = 0; i < 60; i++) {
    avatar.pose(position, .75, 1.6, true, 1 / 60);
    kneeDifference = Math.max(kneeDifference, Math.abs(bones[8].rotation.x - bones[11].rotation.x));
  }
  assert.ok(kneeDifference > .4);
  for (let i = 0; i < 18; i++) avatar.pose(position, .75, 5.2, false, 1 / 60);
  assert.ok(bones[8].rotation.x < -.85 && bones[11].rotation.x < -.85);
  assert.ok(bones.every(bone => bone.rotation.toArray().slice(0, 3).every(Number.isFinite)));
  assert.ok(avatar.group.quaternion.equals(externalTilt));
  assert.ok(avatar.group.position.equals(position));
});
