import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DoubleSide, MeshLambertMaterial, MeshStandardMaterial, Texture, WebGLCoordinateSystem, WebGPUCoordinateSystem } from 'three';
import { crowdBatchMaterial } from './crowd-material.ts';
import { bodyCount, crowdAppearance, crowdLimit, crowdTier, nearCrowd, sidewalkTrack, variantCount } from './crowd-profile.ts';
import { streetDensity } from './weather.ts';

test('WebGPU crowd batches share a lit atlas cutout without changing the near or WebGL material', () => {
  const atlas = new Texture();
  const source = new MeshStandardMaterial({ map: atlas, color: 0x123456, side: DoubleSide,
    alphaTest: .35, alphaToCoverage: true, depthWrite: false });
  const batchMaterial = crowdBatchMaterial(WebGPUCoordinateSystem);
  const material = batchMaterial(source);
  assert.ok(material instanceof MeshLambertMaterial);
  assert.equal(batchMaterial(source), material);
  assert.equal(material.map, atlas);
  assert.equal(material.color.getHex(), source.color.getHex());
  assert.equal(material.side, DoubleSide);
  assert.equal(material.alphaTest, .35);
  assert.equal(material.alphaToCoverage, true);
  assert.equal(material.depthWrite, true);
  assert.equal(source.depthWrite, false);
  assert.equal(crowdBatchMaterial(WebGLCoordinateSystem)(source), source);
});

test('crowd seeds select all fitted combinations, with bounded height and varied movement', () => {
  const combinations = new Set();
  const cadences = new Set();
  const phases = new Set();
  for (let seed = 0; seed < 300; seed++) {
    const appearance = crowdAppearance(seed);
    assert.deepEqual(appearance, crowdAppearance(seed));
    assert.ok(appearance.height >= .95 && appearance.height <= 1.05);
    combinations.add(`${appearance.body}:${appearance.style}`);
    cadences.add(appearance.cadence);
    phases.add(appearance.phase);
  }
  assert.equal(combinations.size, bodyCount * variantCount);
  assert.equal(cadences.size, 300);
  assert.equal(phases.size, 300);
});

test('crowd LOD has hysteresis at both thresholds', () => {
  for (const [distance, previous, expected] of [[15, 2, 0], [20, 0, 0], [20, 1, 1], [22, 0, 1],
    [45, 2, 1], [48, 1, 1], [48, 2, 2], [52, 1, 2]]) {
    assert.equal(crowdTier(distance ** 2, previous), expected);
  }
});

test('clock density scales to the selected preset without increasing the procedural fallback cap', () => {
  assert.equal(crowdLimit(100, streetDensity(17.5).crowd, true), 100);
  assert.equal(crowdLimit(30, streetDensity(17.5).crowd, true), 30);
  assert.ok(crowdLimit(100, streetDensity(2).crowd, true) < 30);
  assert.equal(crowdLimit(100, streetDensity(17.5).crowd, false), 14);
  assert.equal(crowdLimit(100, streetDensity(2).crowd, false), 3);
});

test('only the four closest eligible walkers use skinning, with a buffer for existing near walkers', () => {
  const walkers = [[12, 2], [8, 0], [5, 2], [14, 2], [13, 0], [24, 0], [17, 2]];
  assert.deepEqual([...nearCrowd(walkers, w => w[0] ** 2, w => w[1])],
    [walkers[2], walkers[1], walkers[4], walkers[0]]);
});

test('sidewalk tracks do not reuse occupied coordinates and stay on the pavers', () => {
  const used = new Set();
  for (const expected of [20, 19.4, 20.6, 19, 21]) {
    const selected = sidewalkTrack(20, x => used.has(x));
    assert.equal(selected, expected);
    used.add(selected);
  }
  assert.equal(sidewalkTrack(20, x => used.has(x)), undefined);
});

test('crowd GLB contains all skinned variants and smaller static LODs with meshopt and KTX2', () => {
  const file = readFileSync(new URL('./public/crowd/pedestrians.glb', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  assert.ok(gltf.extensionsRequired.includes('EXT_meshopt_compression'));
  assert.ok(gltf.extensionsRequired.includes('KHR_texture_basisu'));
  assert.deepEqual(gltf.images.map(image => image.mimeType), ['image/ktx2']);
  function primitive(name, skinned) {
    const root = gltf.nodes.find(node => node.name === name);
    assert.ok(root, name);
    const part = root.mesh === undefined ? gltf.nodes[root.children[0]] : root;
    assert.equal(part.skin !== undefined, skinned, name);
    const [geometry, ...extra] = gltf.meshes[part.mesh].primitives;
    assert.equal(extra.length, 0, name);
    return gltf.accessors[geometry.indices].count;
  }
  for (let index = 0; index < bodyCount; index++) {
    const prefix = `crowd_${String(index).padStart(2, '0')}`;
    const mid = primitive(`${prefix}_mid`, false);
    const far = primitive(`${prefix}_far`, false);
    assert.ok(mid > far);
    for (let style = 0; style < variantCount; style++) {
      assert.ok(primitive(`${prefix}_${style}_near`, true) > mid);
    }
  }
});
