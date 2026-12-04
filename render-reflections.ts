import * as THREE from 'three';

export class GlossyMask {
  private readonly buffer = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  readonly texture = this.buffer.texture;
  private readonly scene = new THREE.Scene();
  private readonly clear = new THREE.Color();
  private readonly proxies = new WeakMap<THREE.Mesh, THREE.Mesh>();
  private readonly mask: THREE.ShaderMaterial;

  constructor(depth: THREE.DepthTexture) {
    this.mask = new THREE.ShaderMaterial({
      uniforms: { sceneDepth: { value: depth }, size: { value: new THREE.Vector2() } },
      vertexShader: /* glsl */`
        varying vec3 viewNormal;
        void main() {
          #include <beginnormal_vertex>
          #include <defaultnormal_vertex>
          #include <begin_vertex>
          #include <project_vertex>
          viewNormal = transformedNormal;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 viewNormal;
        uniform highp sampler2D sceneDepth;
        uniform vec2 size;
        void main() {
          float depth = texture2D(sceneDepth, gl_FragCoord.xy / size).r;
          if (gl_FragCoord.z > depth + .000006) discard;
          gl_FragColor = vec4(normalize(viewNormal) * .5 + .5, 1.0);
        }
      `,
    });
  }

  setSize(w: number, h: number) {
    this.buffer.setSize(w, h);
    this.mask.uniforms.size.value.set(w, h);
  }

  render(renderer: THREE.WebGLRenderer, source: THREE.Scene, camera: THREE.Camera) {
    this.scene.clear();
    source.traverseVisible(object => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const material = mesh.material as THREE.MeshPhysicalMaterial;
      if (!material.isMeshStandardMaterial || !material.visible || material.transparent
          || material.roughness > .36 || !(material.clearcoat > .4 || material.metalness > .55)) return;
      let proxy = this.proxies.get(mesh);
      if (!proxy) {
        if (mesh.isInstancedMesh) {
          const instance = new THREE.InstancedMesh(mesh.geometry, this.mask, 0);
          instance.instanceMatrix = mesh.instanceMatrix;
          instance.boundingSphere = mesh.boundingSphere;
          const dispose = () => {
            mesh.removeEventListener('dispose', dispose);
            instance.removeFromParent();
            instance.dispose();
            this.proxies.delete(mesh);
          };
          mesh.addEventListener('dispose', dispose);
          proxy = instance;
        } else proxy = new THREE.Mesh(mesh.geometry, this.mask);
        proxy.matrixAutoUpdate = false;
        this.proxies.set(mesh, proxy);
      }
      if (mesh.isInstancedMesh) (proxy as THREE.InstancedMesh).count = mesh.count;
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
      this.scene.add(proxy);
    });
    this.scene.background = null;
    renderer.getClearColor(this.clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.buffer);
    renderer.render(this.scene, camera);
    renderer.setClearColor(this.clear, alpha);
  }
}
