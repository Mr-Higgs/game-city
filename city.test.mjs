import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { InstancedMesh, Matrix4 } from 'three';
import { City } from './city.ts';

const near = (a, b) => Math.abs(a - b) < .001;
const batch = (group, material) => group.children.find(
  item => item instanceof InstancedMesh && item.material.name === material,
);
const instances = mesh => Array.from({ length: mesh.count }, (_, index) => {
  const matrix = new Matrix4();
  mesh.getMatrixAt(index, matrix);
  return matrix.elements;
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
