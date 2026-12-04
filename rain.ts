import * as THREE from 'three';
import type { SceneMaterials } from './scene-materials';

const maxDrops = 2100;

export class Rain {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { seconds: { value: 0 }, amount: { value: 0 }, focus: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */`
      attribute float tail;
      uniform float seconds, amount;
      uniform vec3 focus;
      varying float fade;
      void main() {
        float speed = mix(17.0, 27.0, position.z);
        float y = mod(position.y * 14.0 - seconds * speed, 14.0) - 3.0 + max(0.0, focus.y - 7.0);
        vec2 cell = mod(position.xz * 24.0 + vec2(y * .24 + seconds * .86, y * .11) - focus.xz, 24.0) - 12.0;
        vec3 point = vec3(cell.x + focus.x + tail * .14, y + tail * mix(.38, .7, position.x), cell.y + focus.z + tail * .065);
        float distanceToCamera = distance(point, cameraPosition);
        fade = (1.0 - smoothstep(8.0, 11.8, max(abs(cell.x), abs(cell.y))))
          * smoothstep(.1, .8, y) * smoothstep(.65, 2.0, distanceToCamera) * mix(.22, 1.0, 1.0 - tail);
        gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float amount;
      varying float fade;
      void main() {
        gl_FragColor = vec4(.60, .71, .82, fade * amount * .42);
      }
    `,
  });
  private readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.Material>;

  constructor(scene: THREE.Scene, nodes?: SceneMaterials) {
    this.lines = new THREE.LineSegments(this.geometry, nodes ? nodes.rain(this.material) : this.material);
    if (nodes) this.material.dispose();
    const positions = new Float32Array(maxDrops * 6);
    const tails = new Float32Array(maxDrops * 2);
    let seed = 4849;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    for (let i = 0; i < maxDrops; i++) {
      const x = random(), y = random(), z = random();
      positions.set([x, y, z, x, y, z], i * 6);
      tails[i * 2 + 1] = 1;
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('tail', new THREE.BufferAttribute(tails, 1));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  update(rain: number, seconds: number, camera: THREE.Camera, budget: number) {
    this.lines.visible = rain > .025 && budget > 0;
    if (!this.lines.visible) return;
    this.material.uniforms.seconds.value = seconds;
    this.material.uniforms.amount.value = rain;
    this.material.uniforms.focus.value.copy(camera.position);
    this.geometry.setDrawRange(0, Math.floor(Math.min(maxDrops, budget) * Math.sqrt(rain)) * 2);
  }
}
