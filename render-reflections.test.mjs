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
