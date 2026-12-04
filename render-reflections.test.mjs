import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { GlossyMask } from './render-reflections.ts';

test('disposing a source instance batch removes and disposes its glossy mask proxy', () => {
  const source = new THREE.Scene();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ metalness: .9, roughness: .1 }), 1);
  source.add(mesh);
  const mask = new GlossyMask(new THREE.DepthTexture());
  let proxy;
  const renderer = {
    getClearColor: color => color.set(0), getClearAlpha: () => 1,
    setClearColor() {}, setRenderTarget() {},
    render: scene => { proxy = scene.children[0]; },
  };
  mask.render(renderer, source, new THREE.Camera());
  assert.ok(proxy?.isInstancedMesh);
  let disposed = 0;
  proxy.addEventListener('dispose', () => disposed++);
  source.remove(mesh);
  mesh.dispose();
  mesh.dispose();
  assert.equal(disposed, 1);
  assert.equal(proxy.parent, null);
});

test('wet-only reflections submit road batches only when wet', () => {
  const source = new THREE.Scene();
  const geometry = new THREE.PlaneGeometry();
  source.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ roughness: .1, metalness: .9 })));
  source.add(new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ name: 'road' }), 1));
  const mask = new GlossyMask(new THREE.DepthTexture());
  let submitted = [];
  const renderer = {
    getClearColor: color => color.set(0), getClearAlpha: () => 1,
    setClearColor() {}, setRenderTarget() {},
    render: scene => { submitted = [...scene.children]; },
  };
  const camera = new THREE.Camera();
  mask.render(renderer, source, camera, .5, true);
  assert.deepEqual(submitted.map(mesh => mesh.userData.reflectionStrength), [.4]);
  mask.render(renderer, source, camera, 0, true);
  assert.deepEqual(submitted, []);
});
