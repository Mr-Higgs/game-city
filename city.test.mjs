import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Color, InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import RenderObject from 'three/src/renderers/common/RenderObject.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { City } from './city.ts';
import { Lighting } from './lighting.ts';
import { NodeCascadeShadows, nodeSceneMaterials } from './node-scene.ts';
import { releaseDisposedInstances } from './node-render-resources.ts';
import { SharedBatchGeometry, nodeCityBatching } from './node-instance-batches.ts';
import { Rain } from './rain.ts';
import { Weather } from './weather.ts';

const near = (a, b) => Math.abs(a - b) < .001;
const batch = (group, material) => group.children.find(
  item => item instanceof InstancedMesh && item.material.name === material,
);
const instances = mesh => Array.from({ length: mesh.count }, (_, index) => {
  const matrix = new Matrix4();
  mesh.getMatrixAt(index, matrix);
  return matrix.elements;
});

test('disposing a streamed batch releases all its node render passes without disposing shared materials', () => {
  const city = new City();
  city.update(3, 3, 0, 1);
  const roads = batch(city.collisionChunks().get('0,0').group, 'road');
  let released = 0;
  let materialDisposals = 0;
  roads.material.addEventListener('dispose', () => materialDisposals++);
  const cache = { createRenderObject(object) {
    return { object, onDispose: () => released++, dispose() { this.onDispose(); } };
  } };
  releaseDisposedInstances({ _objects: cache });
  cache.createRenderObject(roads);
  cache.createRenderObject(roads);
  const alreadyReleased = cache.createRenderObject(roads);
  alreadyReleased.dispose();
  city.update(420, -400, 0, 1);
  assert.equal(released, 3);
  assert.equal(materialDisposals, 0);
});

test('native WebGPU city batches share a shader key but own their transforms and render resources', () => {
  const batching = nodeCityBatching({ library: { fromMaterial: material =>
    material.isNodeMaterial ? material : Object.assign(new MeshStandardNodeMaterial(), { name: material.name }),
  } });
  const city = new City(nodeSceneMaterials, batching);
  city.update(3, 3, 0, 1);
  const road = key => city.collisionChunks().get(key).group.children.find(mesh => mesh.material?.name === 'road');
  const a = road('0,0'), b = road('1,0');
  assert.ok(a.geometry instanceof SharedBatchGeometry);
  assert.equal(a.material, b.material);
  const keyFor = object => RenderObject.prototype.getMaterialCacheKey.call({
    material: object.material, object, geometry: object.geometry, renderer: { library: {} },
    context: { id: 1 }, clippingContextCacheKey: '', getGeometryCacheKey: RenderObject.prototype.getGeometryCacheKey,
  });
  assert.equal(keyFor(a), keyFor(b));
  const translation = mesh => mesh.geometry.getAttribute('batchMatrix3');
  assert.notEqual(translation(a).data.array, translation(b).data.array);
  assert.notEqual(translation(a).getX(0), translation(b).getX(0));
  assert.equal(a.geometry.instanceCount, translation(a).count);
  assert.ok(a.geometry.boundingSphere.containsPoint(new Vector3(translation(a).getX(0),
    translation(a).getY(0), translation(a).getZ(0))));
  let released = 0;
  const cache = { createRenderObject(object) {
    return { object, onDispose: () => released++, dispose() { this.onDispose(); } };
  } };
  releaseDisposedInstances({ _objects: cache });
  cache.createRenderObject(a);
  cache.createRenderObject(b);
  city.update(-380, -380, 0, 1);
  assert.equal(released, 2);
});

test('Prism wall and lobby bays are instanced on all four sides of the original building collider', () => {
  const city = new City();
  city.update(3, 3, 0, 1);
  const { group, solids } = city.collisionChunks().get('0,0');
  const building = solids.find(({ x, z }) => x === 27 && z === 35);
  assert.ok(building.h > 14);
  for (const name of ['prism', 'lobby']) {
    const walls = batch(group, name);
    const faces = instances(walls);
    const { x, z, w, d } = building;
    for (const [cx, cz, nx, nz] of [
      [x - w / 2, z, -1, 0], [x + w / 2, z, 1, 0],
      [x, z - d / 2, 0, -1], [x, z + d / 2, 0, 1],
    ]) {
      assert.ok(faces.some(m => near(m[12], cx) && near(m[14], cz)
        && near(m[8] / Math.hypot(m[8], m[10]), nx)
        && near(m[10] / Math.hypot(m[8], m[10]), nz)));
    }
    assert.equal(walls.material.emissiveIntensity, 0);
  }
  city.update(3, 3, 10, 0);
  assert.ok(batch(group, 'prism').material.emissiveIntensity > 1);
  assert.ok(batch(group, 'lobby').material.emissiveIntensity > 1);
});

test('street markings are batched above their road on each side of an interior junction', () => {
  const city = new City();
  city.update(3, 3, 0, 1);
  const { group, detail } = city.collisionChunks().get('0,0');
  const markings = batch(group, 'paint');
  const roads = batch(group, 'road');
  assert.equal(markings.castShadow, false);
  assert.equal(roads.castShadow, false);
  assert.ok(batch(detail, 'iron'));
  const stripes = instances(markings);
  const roadHeight = instances(roads)[0][13];
  for (const [axis, across, edge] of [[14, 12, 14.1], [14, 12, -2.1], [12, 14, 14.1], [12, 14, -2.1]]) {
    const crossing = stripes.filter(m => near(m[axis], edge) && m[across] > 0 && m[across] < 12);
    assert.equal(crossing.length, 8);
    assert.ok(crossing.every(m => m[13] > roadHeight));
  }
});

test('street surfaces use distinct shader programs and only asphalt gets puddles', () => {
  const city = new City();
  city.update(3, 3, 0, 1);
  const { group } = city.collisionChunks().get('0,0');
  const surfaces = ['road', 'pavers', 'paint'];
  const materials = surfaces.map(kind => batch(group, kind).material);
  assert.equal(new Set(materials.map(material => material.customProgramCacheKey())).size, surfaces.length);
  for (const material of materials) {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <uv_vertex>',
      fragmentShader: '#include <common>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>' };
    material.onBeforeCompile(shader);
    assert.equal('roadWetness' in shader.uniforms, material.name === 'road');
    assert.equal(shader.fragmentShader.includes('float puddles'), material.name === 'road');
  }
});

test('node scene factories install custom materials and preserve the wet asphalt variant', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const shadows = new NodeCascadeShadows(scene);
  const materials = nodeSceneMaterials;
  const lighting = new Lighting(scene, camera, undefined, { materials, shadows, environment: () => null });
  const city = new City(materials);
  scene.add(city.group);
  const rain = new Rain(scene, materials);
  const sunlight = lighting.update(18, camera, 12, new Weather(), true);
  rain.update(.7, 12, camera, 500);
  city.update(3, 3, 12, sunlight, lighting, { hour: 18, day: 1, wetness: .7 });

  const { group } = city.collisionChunks().get('0,0');
  for (const kind of ['road', 'pavers', 'paint']) {
    const { material } = batch(group, kind);
    assert.ok(material.isMeshStandardNodeMaterial && material.colorNode && material.roughnessNode);
    assert.equal(Boolean(material.metalnessNode), kind === 'road');
  }
  assert.ok(batch(group, 'prism').material.facadeColor);
  assert.ok(city.group.children.find(object => object.material?.fragmentNode));
  assert.ok(scene.children.find(object => object.isMesh && object.material.fragmentNode));
  assert.ok(scene.children.find(object => object.isLineSegments && object.visible && object.material.positionNode));
});

test('node shadow presets replace the source light and keep the legacy split distances', () => {
  const scene = new Scene();
  const shadows = new NodeCascadeShadows(scene);
  const light = () => scene.children.find(object => object.isDirectionalLight);
  for (const [count, size, splits] of [[3, 2048, [18, 44]], [2, 2048, [29]], [1, 1024, []]]) {
    const previous = light();
    shadows.configure(count, size);
    assert.notEqual(light(), previous);
    assert.equal(scene.children.filter(object => object.isDirectionalLight).length, 1);
    assert.equal(light().shadow.mapSize.width, size);
    const node = light().shadow.shadowNode;
    const breaks = [];
    node.customSplitsCallback(count, .2, 108, breaks);
    assert.deepEqual(breaks, [...splits.map(distance => distance / 108), 1]);
    shadows.configure(count, size);
    assert.equal(light().shadow.shadowNode, node);
  }
  shadows.update(new Vector3(0, 1, 0), new Color(0xffffff), 2, () => {});
  assert.deepEqual(light().position.toArray(), [0, 1, 0]);
  assert.equal(light().intensity, 2);
});
